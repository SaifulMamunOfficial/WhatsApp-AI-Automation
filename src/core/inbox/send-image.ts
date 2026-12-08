import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { looksLike } from "@/core/media/download";
import { readMedia, saveMedia } from "@/core/media/storage";
import { webmOpusToOgg } from "@/core/media/webm-opus";
import type { OutgoingMediaMime } from "@/channels/types";
import { publishInboxEvent } from "./events";
import type { Db } from "./ingest";
import { replyWindow } from "./window";
import { findReplyTarget, REPLY_TARGET_MISSING, type SendDeps } from "./send";

// Staff send a picture to a customer from the inbox. Same rules as a text reply (the channel's
// reply window, HUMAN_AGENT only for a real person) plus limits on the file itself.

/** `captionAsText`: Messenger cannot put text under a picture, so the caller sends it as a separate message. */
/** `fileMissing`: nothing was sent because the stored file is gone (the caller may send the text instead). */
export type SendImageResult = { ok: true; messageId: string; captionAsText: string | null } | { ok: false; error: string; fileMissing?: true };

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // WhatsApp's limit for images
export const MAX_CAPTION = 1000; // WhatsApp captions allow 1024

const TYPES = { "image/jpeg": "jpg", "image/png": "png" } as const;
type ImageMime = keyof typeof TYPES;

export const isImageMime = (m: string): m is ImageMime => m in TYPES;

export interface ImageFile {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

export interface SendImageDeps extends SendDeps {
  /** Where the sent picture is kept so the inbox can show it. Defaults to MEDIA_DIR. */
  dir?: string;
}

/** Checks the file; returns what is wrong, or null. Exported for the reply box's server action and tests. */
export function validateImage(file: ImageFile): string | null {
  if (!isImageMime(file.mimeType)) return "শুধু JPEG বা PNG ছবি পাঠানো যায়।";
  if (file.bytes.byteLength === 0) return "ফাইল খালি।";
  if (file.bytes.byteLength > MAX_IMAGE_BYTES) return "ছবি ৫ MB-এর বেশি হতে পারবে না।";
  if (!looksLike(file.mimeType, file.bytes)) return "ফাইলটা আসলে ছবি নয় বা ধরন মিলছে না।";
  return null;
}

export async function sendImageReply(
  db: Db,
  deps: SendImageDeps,
  input: { conversationId: string; userId: string; file: ImageFile; caption?: string; replyToMessageId?: string },
): Promise<SendImageResult> {
  const problem = validateImage(input.file);
  if (problem) return { ok: false, error: problem };
  const caption = (input.caption ?? "").trim();
  if (caption.length > MAX_CAPTION) return { ok: false, error: `লেখা সর্বোচ্চ ${MAX_CAPTION} অক্ষরের হতে পারে।` };
  const mime = input.file.mimeType as ImageMime;
  return sendMedia(db, deps, {
    conversationId: input.conversationId,
    sender: { kind: "human", userId: input.userId },
    file: { bytes: input.file.bytes, mimeType: mime, fileName: input.file.fileName },
    store: () => saveMedia(input.file.bytes, TYPES[mime], deps.dir),
    caption,
    replyToMessageId: input.replyToMessageId,
  });
}

export const MAX_VOICE_BYTES = 16 * 1024 * 1024; // WhatsApp's limit for audio

/**
 * Staff send a voice recording from the inbox. Browsers record different formats: Firefox Ogg/Opus
 * (sent as is), Chrome/Edge WebM/Opus (re-boxed into Ogg/Opus, which WhatsApp needs for voice), Safari
 * MP4/AAC (sent as audio/mp4). The content is checked, not just the declared type.
 */
export async function sendVoiceReply(
  db: Db,
  deps: SendImageDeps,
  input: { conversationId: string; userId: string; file: ImageFile },
): Promise<SendImageResult> {
  const { bytes } = input.file;
  if (bytes.byteLength === 0) return { ok: false, error: "রেকর্ডিং খালি।" };
  if (bytes.byteLength > MAX_VOICE_BYTES) return { ok: false, error: "ভয়েস মেসেজ ১৬ MB-এর বেশি হতে পারবে না।" };
  const base = input.file.mimeType.split(";")[0].trim().toLowerCase();
  const starts = (...sig: number[]) => sig.every((v, i) => bytes[i] === v);

  let out: { bytes: Uint8Array; mimeType: "audio/ogg" | "audio/mp4"; ext: string };
  if (base === "audio/ogg" && starts(0x4f, 0x67, 0x67, 0x53)) out = { bytes, mimeType: "audio/ogg", ext: "ogg" };
  else if ((base === "audio/webm" || base === "video/webm") && starts(0x1a, 0x45, 0xdf, 0xa3)) {
    try {
      out = { bytes: webmOpusToOgg(bytes), mimeType: "audio/ogg", ext: "ogg" };
    } catch {
      return { ok: false, error: "রেকর্ডিংটা পড়া যায়নি। আবার রেকর্ড করুন।" };
    }
  } else if (base === "audio/mp4" && looksLike("video/mp4", bytes)) out = { bytes, mimeType: "audio/mp4", ext: "m4a" };
  else return { ok: false, error: "এই ধরনের অডিও পাঠানো যায় না।" };

  return sendMedia(db, deps, {
    conversationId: input.conversationId,
    sender: { kind: "human", userId: input.userId },
    file: { bytes: out.bytes, mimeType: out.mimeType, fileName: `voice.${out.ext}` },
    store: () => saveMedia(out.bytes, out.ext, deps.dir),
    caption: "",
  });
}

export const MAX_STICKER_BYTES = 500 * 1024; // WhatsApp: 100 KB static, 500 KB animated

const isWebp = (b: Uint8Array) =>
  b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

/**
 * Staff send a sticker (WhatsApp only): either one already in our storage (a sticker that came in or
 * went out before, by its message_media id) or a new .webp file. WhatsApp wants 512x512 WebP; Meta
 * itself refuses anything else, and that error is shown on the message.
 */
export async function sendStickerReply(
  db: Db,
  deps: SendImageDeps,
  input: { conversationId: string; userId: string; mediaId?: string; file?: ImageFile },
): Promise<SendImageResult> {
  const [conv] = await db
    .select({ channelType: schema.channels.type })
    .from(schema.conversations)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.conversations.channelId))
    .where(eq(schema.conversations.id, input.conversationId))
    .limit(1);
  if (!conv) return { ok: false, error: "কথোপকথন পাওয়া যায়নি।" };
  if (conv.channelType !== "whatsapp") return { ok: false, error: "স্টিকার শুধু WhatsApp-এ পাঠানো যায়।" };

  let bytes: Uint8Array;
  let store: () => Promise<string>;
  if (input.mediaId) {
    const [m] = await db
      .select({ storageKey: schema.messageMedia.storageKey, mimeType: schema.messageMedia.mimeType, status: schema.messageMedia.status })
      .from(schema.messageMedia)
      .where(eq(schema.messageMedia.id, input.mediaId))
      .limit(1);
    if (!m || m.status !== "ready" || !m.storageKey || m.mimeType !== "image/webp") return { ok: false, error: "স্টিকারটা পাওয়া যায়নি।" };
    const stored = await readMedia(m.storageKey, deps.dir);
    if (!stored) return { ok: false, error: "স্টিকারটা পাওয়া যায়নি।" };
    bytes = new Uint8Array(stored);
    const key = m.storageKey;
    store = async () => key;
  } else if (input.file) {
    bytes = input.file.bytes;
    store = () => saveMedia(bytes, "webp", deps.dir);
  } else return { ok: false, error: "ভুল অনুরোধ।" };

  if (!isWebp(bytes)) return { ok: false, error: "স্টিকার হতে হবে WebP ফাইল।" };
  if (bytes.byteLength > MAX_STICKER_BYTES) return { ok: false, error: "স্টিকার ৫০০ KB-এর বেশি হতে পারবে না।" };
  return sendMedia(db, deps, {
    conversationId: input.conversationId,
    sender: { kind: "human", userId: input.userId },
    file: { bytes, mimeType: "image/webp", fileName: "sticker.webp" },
    store,
    caption: "",
  });
}

/** A file kept in MEDIA_DIR (for example a keyword rule's picture/video). */
export interface StoredMedia {
  storageKey: string;
  mimeType: OutgoingMediaMime;
  fileName: string;
}

/**
 * The bot sends a stored picture/video with the reply text as its caption (WhatsApp) or as a
 * following text (Messenger: `captionAsText`). Same window rules as a bot text: never HUMAN_AGENT.
 * Does not pause the bot.
 */
export async function sendBotMedia(db: Db, deps: SendImageDeps, input: { conversationId: string; media: StoredMedia; caption: string }): Promise<SendImageResult> {
  const bytes = await readMedia(input.media.storageKey, deps.dir);
  if (!bytes) return { ok: false, error: "ফাইলটা সার্ভারে পাওয়া যায়নি।", fileMissing: true };
  return sendMedia(db, deps, {
    conversationId: input.conversationId,
    sender: { kind: "bot" },
    file: { bytes: new Uint8Array(bytes), mimeType: input.media.mimeType, fileName: input.media.fileName },
    store: async () => input.media.storageKey,
    caption: input.caption.trim().slice(0, MAX_CAPTION),
  });
}

async function sendMedia(
  db: Db,
  deps: SendImageDeps,
  input: {
    conversationId: string;
    sender: { kind: "human"; userId: string } | { kind: "bot" };
    file: { bytes: Uint8Array; mimeType: OutgoingMediaMime; fileName: string };
    /** Puts the file in our storage (or names the copy already there) and returns its key. */
    store: () => Promise<string>;
    caption: string;
    /** Our row id of a message in this conversation to quote (staff only). */
    replyToMessageId?: string;
  },
): Promise<SendImageResult> {
  const fail = (error: string) => ({ ok: false as const, error });
  const { caption, file } = input;
  const human = input.sender.kind === "human" ? input.sender : null;

  const [row] = await db
    .select({ conversation: schema.conversations, channel: schema.channels, toId: schema.contactIdentities.externalId })
    .from(schema.conversations)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.conversations.channelId))
    .innerJoin(schema.contactIdentities, eq(schema.contactIdentities.id, schema.conversations.identityId))
    .where(eq(schema.conversations.id, input.conversationId))
    .limit(1);
  if (!row) return fail("কথোপকথন পাওয়া যায়নি।");
  const { conversation, channel } = row;
  if (!channel.accessTokenEncrypted || channel.status === "disconnected") return fail("এই চ্যানেল এখনো সংযুক্ত নয় বা বিচ্ছিন্ন।");

  const adapter = deps.adapterFor(channel.type);
  if (!adapter.sendImage) return fail("এই চ্যানেলে ছবি পাঠানো যায় না।");

  const now = deps.now?.() ?? new Date();
  const window = replyWindow(channel.type, conversation.lastCustomerMessageAt, { now, sender: human ? "human" : "bot" });
  if (window.mode === "closed") {
    return fail(
      window.reason === "template_required"
        ? "২৪ ঘণ্টা পার হয়ে গেছে। WhatsApp-এ এখন শুধু অনুমোদিত template পাঠানো যায়।"
        : window.reason === "expired"
          ? "উত্তর দেওয়ার সময় (Messenger-এ সর্বোচ্চ ৭ দিন) শেষ।"
          : "এই গ্রাহক এখনো কোনো মেসেজ পাঠাননি, তাই উত্তর দেওয়া যাবে না।",
    );
  }
  const humanAgent = window.mode === "human_agent_only";
  const replyToExternalId = input.replyToMessageId ? await findReplyTarget(db, conversation.id, input.replyToMessageId) : null;
  if (input.replyToMessageId && !replyToExternalId) return fail(REPLY_TARGET_MISSING);
  const type = file.mimeType === "image/webp" ? "sticker" : file.mimeType.startsWith("video/") ? "video" : file.mimeType.startsWith("audio/") ? "audio" : "image";

  // Keep our own copy first (the inbox shows it from there), then record as pending, then send.
  const storageKey = await input.store();
  // Messenger sends the caption as a separate text; audio and stickers have no caption anywhere.
  const shownCaption = channel.type === "whatsapp" && type !== "audio" && type !== "sticker" ? caption : "";
  const [pending] = await db
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      channelId: channel.id,
      direction: "outbound",
      source: "api",
      type,
      body: shownCaption || null,
      status: "pending",
      sentByUserId: human?.userId ?? null,
      sentByBot: !human,
      sentAt: now,
      replyToExternalId,
    })
    .returning({ id: schema.messages.id });
  await db.insert(schema.messageMedia).values({
    messageId: pending.id,
    refKind: "upload",
    ref: "",
    mimeType: file.mimeType,
    fileName: file.fileName.slice(0, 120),
    status: "ready",
    storageKey,
    sizeBytes: file.bytes.byteLength,
  });

  let externalId: string;
  try {
    ({ externalId } = await adapter.sendImage({
      channelExternalId: channel.externalId,
      accessToken: decryptSecret(channel.accessTokenEncrypted),
      to: row.toId,
      bytes: file.bytes,
      mimeType: file.mimeType,
      fileName: file.fileName,
      caption: shownCaption || undefined,
      humanAgent,
      ...(replyToExternalId ? { replyToExternalId } : {}),
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "পাঠানো যায়নি।";
    await db.update(schema.messages).set({ status: "failed", error: message }).where(eq(schema.messages.id, pending.id));
    publishInboxEvent({ type: "conversation", conversationId: conversation.id });
    return fail(message);
  }

  // Messenger may echo our own message back before we get here; keep the echo row, drop ours.
  const [existing] = await db.select({ id: schema.messages.id }).from(schema.messages).where(eq(schema.messages.externalId, externalId)).limit(1);
  let messageId = pending.id;
  if (existing) {
    await db.delete(schema.messages).where(eq(schema.messages.id, pending.id)); // its media row goes with it (cascade)
    await db.update(schema.messages).set({ source: "api", sentByUserId: human?.userId ?? null, sentByBot: !human, status: "sent", replyToExternalId }).where(eq(schema.messages.id, existing.id));
    messageId = existing.id;
  } else {
    await db.update(schema.messages).set({ externalId, status: "sent" }).where(eq(schema.messages.id, pending.id));
  }

  await db
    .update(schema.conversations)
    .set({
      lastMessageAt: now,
      lastOutboundMessageAt: now,
      lastMessagePreview: (shownCaption || `[${type}]`).slice(0, 200),
      // A person stepping in silences the bot; the bot's own picture does not.
      ...(human ? { botPaused: true, needsHuman: false } : {}),
    })
    .where(eq(schema.conversations.id, conversation.id));

  publishInboxEvent({ type: "conversation", conversationId: conversation.id });
  return { ok: true, messageId, captionAsText: channel.type === "messenger" && caption ? caption : null };
}
