"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getAdapter } from "@/channels/registry";
import { requireUser } from "@/core/auth/dal";
import { db } from "@/db";
import { addNote, assignConversation, markRead, resumeBot, setConversationStatus, type MutationResult } from "./mutations";
import { sendReply } from "./send";
import { sendImageReply, sendStickerReply, sendVoiceReply } from "./send-image";
import { reactToMessage } from "./react";
import { sendTemplateToConversation } from "./send-template";
import { requestPhoneNumber } from "./request-number";
import { transferConversation } from "./transfer";
import { generateAiDraft, type DraftResult } from "@/core/ai/draft";

// Server Actions are public HTTP endpoints: every one re-checks the session and
// validates its input, regardless of what the UI shows.

export interface FormState {
  error?: string;
  /** Changes on every success so forms can reset themselves. */
  okAt?: number;
}

const idSchema = z.uuid();
const done = (): FormState => ({ okAt: Date.now() });

function finish(result: MutationResult): FormState {
  if (!result.ok) return { error: result.error };
  revalidatePath("/inbox");
  return done();
}

/** Staff ask a WhatsApp customer who hides their number to share it (button message). */
export async function requestNumberAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return { error: "ভুল অনুরোধ।" };
  const result = await requestPhoneNumber(db, {}, { conversationId: id.data, userId: user.id });
  if (!result.ok) return { error: result.error };
  revalidatePath("/inbox");
  return done();
}

/** Staff send one approved WhatsApp template to this conversation's customer (after the 24h window). */
export async function sendTemplateAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const conversationId = idSchema.safeParse(formData.get("conversationId"));
  const templateId = idSchema.safeParse(formData.get("templateId"));
  const count = z.coerce.number().int().min(0).max(20).safeParse(formData.get("varCount"));
  if (!conversationId.success || !templateId.success || !count.success) return { error: "ভুল অনুরোধ।" };
  const params = Array.from({ length: count.data }, (_, i) => String(formData.get(`p${i + 1}`) ?? ""));

  const result = await sendTemplateToConversation(db, {}, { conversationId: conversationId.data, templateId: templateId.data, params, userId: user.id });
  if (!result.ok) return { error: result.error };
  revalidatePath("/inbox");
  return done();
}

export async function replyAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return { error: "ভুল অনুরোধ।" };
  // Quoting a message ("reply to"): empty means a plain reply.
  const rawReplyTo = String(formData.get("replyToMessageId") ?? "");
  const replyTo = rawReplyTo ? idSchema.safeParse(rawReplyTo) : null;
  if (replyTo && !replyTo.success) return { error: "ভুল অনুরোধ।" };
  const replyToMessageId = replyTo?.data;

  // A picture was attached: send it (the text becomes its caption).
  const attached = formData.get("file");
  if (attached instanceof File && attached.size > 0) {
    const caption = String(formData.get("text") ?? "");
    const sent = await sendImageReply(
      db,
      { adapterFor: getAdapter },
      { conversationId: id.data, userId: user.id, file: { bytes: new Uint8Array(await attached.arrayBuffer()), mimeType: attached.type, fileName: attached.name || "photo" }, caption, replyToMessageId },
    );
    if (!sent.ok) return { error: sent.error };
    // Messenger has no caption under a picture: send the text as a second message.
    if (sent.captionAsText) {
      const text = await sendReply(db, { adapterFor: getAdapter }, { conversationId: id.data, text: sent.captionAsText, sender: "human", userId: user.id });
      if (!text.ok) return { error: text.error };
    }
    revalidatePath("/inbox");
    return done();
  }

  const result = await sendReply(
    db,
    { adapterFor: getAdapter },
    { conversationId: id.data, text: String(formData.get("text") ?? ""), sender: "human", userId: user.id, replyToMessageId },
  );
  if (!result.ok) return { error: result.error };
  revalidatePath("/inbox");
  return done();
}

/** A voice recording from the reply box. */
export async function voiceAction(formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  const file = formData.get("file");
  if (!id.success || !(file instanceof File) || file.size === 0) return { error: "ভুল অনুরোধ।" };
  const sent = await sendVoiceReply(
    db,
    { adapterFor: getAdapter },
    { conversationId: id.data, userId: user.id, file: { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, fileName: file.name || "voice" } },
  );
  if (!sent.ok) return { error: sent.error };
  revalidatePath("/inbox");
  return done();
}

/** Sends a sticker: a stored one (`mediaId`) or a new .webp file (`file`). WhatsApp only. */
export async function stickerAction(formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return { error: "ভুল অনুরোধ।" };
  const mediaRaw = formData.get("mediaId");
  const media = mediaRaw ? idSchema.safeParse(mediaRaw) : null;
  const file = formData.get("file");
  if (media && !media.success) return { error: "ভুল অনুরোধ।" };
  const upload = file instanceof File && file.size > 0 ? { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, fileName: file.name || "sticker.webp" } : undefined;
  if (!media && !upload) return { error: "ভুল অনুরোধ।" };
  const sent = await sendStickerReply(db, { adapterFor: getAdapter }, { conversationId: id.data, userId: user.id, mediaId: media?.data, file: upload });
  if (!sent.ok) return { error: sent.error };
  revalidatePath("/inbox");
  return done();
}

/** Reacts to a message with an emoji ("" removes our reaction). WhatsApp only. */
export async function reactAction(conversationId: string, messageId: string, emoji: string): Promise<FormState> {
  const user = await requireUser();
  const c = idSchema.safeParse(conversationId);
  const m = idSchema.safeParse(messageId);
  if (!c.success || !m.success || typeof emoji !== "string") return { error: "ভুল অনুরোধ।" };
  const r = await reactToMessage(db, {}, { conversationId: c.data, messageId: m.data, userId: user.id, emoji });
  if (!r.ok) return { error: r.error };
  revalidatePath("/inbox");
  return done();
}

export async function noteAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return { error: "ভুল অনুরোধ।" };
  return finish(await addNote(db, user, id.data, String(formData.get("body") ?? "")));
}

export async function assignAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  const raw = String(formData.get("userId") ?? "");
  const target = raw === "" ? null : idSchema.safeParse(raw);
  if (!id.success || (target !== null && !target.success)) return;
  await assignConversation(db, user, id.data, target === null ? null : target.data!);
  revalidatePath("/inbox");
}

export async function statusAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  const status = z.enum(["open", "closed"]).safeParse(formData.get("status"));
  if (!id.success || !status.success) return;
  await setConversationStatus(db, id.data, status.data);
  revalidatePath("/inbox");
}

export async function resumeBotAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return;
  await resumeBot(db, id.data);
  revalidatePath("/inbox");
}

export async function markReadAction(conversationId: string): Promise<void> {
  await requireUser();
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return;
  await markRead(db, id.data);
}

export async function transferAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = idSchema.safeParse(formData.get("conversationId"));
  if (!id.success) return { error: "ভুল অনুরোধ।" };

  const rawTarget = String(formData.get("toUserId") ?? "");
  const target = rawTarget === "" ? null : idSchema.safeParse(rawTarget);
  if (target !== null && !target.success) return { error: "ভুল মেম্বার আইডি।" };

  const note = String(formData.get("note") ?? "").trim() || undefined;

  const result = await transferConversation(
    db,
    {
      conversationId: id.data,
      toUserId: target ? target.data : null,
      note,
    },
    { id: user.id, name: user.name, role: user.role },
  );

  if (!result.ok) return { error: result.error };
  revalidatePath("/inbox");
  return done();
}

export async function aiDraftAction(conversationId: string): Promise<DraftResult> {
  const user = await requireUser();
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return { ok: false, code: "error", error: "ভুল অনুরোধ।" };

  return generateAiDraft(db, { conversationId: id.data, userId: user.id });
}
