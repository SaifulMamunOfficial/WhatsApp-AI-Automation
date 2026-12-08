import type { MessageChange, NormalizedMessage, WebhookEvents } from "../types";

// Parses Facebook Messenger webhooks (object: page). Defensive: unknown shapes are
// skipped, never thrown on.
//
// Subscribed fields: messages, message_echoes, messaging_postbacks. Delivery and read
// receipts are not subscribed (read receipts are watermark-based, not per message).

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (v: unknown): string | undefined => (isObj(v) ? str(v.id) : undefined);

/** app_id Meta reports for messages sent from the Page inbox / Meta Business Suite (Graph v12+). */
export const PAGE_INBOX_APP_ID = "26390203743090";

export interface MessengerParseOptions {
  /** Our own Meta App id. Echoes of messages sent through our API carry this app_id. */
  ownAppId?: string;
}

function toDate(ts: unknown): Date {
  const n = Number(ts); // Messenger timestamps are milliseconds
  return Number.isFinite(n) && n > 0 ? new Date(n) : new Date();
}

export function parseMessengerWebhook(payload: unknown, opts: MessengerParseOptions = {}): WebhookEvents {
  const out: WebhookEvents = { messages: [], statuses: [] };
  if (!isObj(payload) || payload.object !== "page") return out;

  for (const entry of arr(payload.entry)) {
    if (!isObj(entry)) continue;
    const entryPageId = str(entry.id);
    for (const event of arr(entry.messaging)) {
      if (!isObj(event)) continue;
      const edit = parseEdit(event);
      if (edit) {
        (out.changes ??= []).push(edit);
        continue;
      }
      const parsed = parseEvent(event, entryPageId, opts);
      if (parsed) out.messages.push(parsed);
    }
  }
  return out;
}

const FILE_TYPES: ReadonlySet<string> = new Set(["image", "audio", "video", "file"]);

/** The download link of a Messenger attachment (only the first attachment of a message is kept). */
function attachmentMedia(att: Obj | undefined): NormalizedMessage["media"] {
  if (!att) return undefined;
  const type = str(att.type);
  if (!type || !FILE_TYPES.has(type) || !isObj(att.payload)) return undefined;
  const url = str(att.payload.url);
  return url ? { kind: "url", ref: url } : undefined;
}

/**
 * `message_edit: { mid, text, num_edit }` (the `message_edits` webhook field; we do not subscribe to
 * it yet, but read it if it arrives). The Page is the recipient.
 */
function parseEdit(event: Obj): MessageChange | undefined {
  const e = event.message_edit;
  const pageId = idOf(event.recipient);
  if (!isObj(e) || !pageId) return undefined;
  const mid = str(e.mid);
  const text = typeof e.text === "string" ? e.text : undefined;
  if (!mid || text === undefined) return undefined;
  return { channelType: "messenger", channelExternalId: pageId, originalExternalId: mid, kind: "edit", text, timestamp: toDate(event.timestamp) };
}

function parseEvent(event: Obj, entryPageId: string | undefined, opts: MessengerParseOptions): NormalizedMessage | null {
  const senderId = idOf(event.sender);
  const recipientId = idOf(event.recipient);
  if (!senderId || !recipientId) return null;
  const timestamp = toDate(event.timestamp);

  if (isObj(event.message)) {
    const m = event.message;
    const mid = str(m.mid);
    if (!mid || m.is_deleted === true) return null;

    const attachments = arr(m.attachments).filter(isObj);
    const type = attachments.length ? (str(attachments[0].type) ?? "attachment") : "text";
    const text = str(m.text);
    const media = attachmentMedia(attachments[0]);
    const isEcho = m.is_echo === true;
    // A reply to a specific message (the customer's or the Page's): `reply_to.mid`, on messages and echoes.
    const replyToExternalId = isObj(m.reply_to) ? str(m.reply_to.mid) : undefined;

    if (isEcho) {
      // Echo: sender is the Page, recipient is the customer.
      const appId = m.app_id !== undefined ? String(m.app_id) : undefined;
      const sentByUs = !!opts.ownAppId && appId === opts.ownAppId;
      return {
        channelType: "messenger",
        channelExternalId: senderId,
        externalId: mid,
        contactExternalId: recipientId,
        direction: "outbound",
        // Sent through our own API => not a human reply, must not pause the bot.
        // Anything else (Page inbox, another connected app) counts as a human/other-system reply.
        source: sentByUs ? "api" : "page_inbox",
        type,
        text,
        replyToExternalId,
        media,
        timestamp,
        raw: m,
      };
    }

    return {
      channelType: "messenger",
      channelExternalId: recipientId || entryPageId || "",
      externalId: mid,
      contactExternalId: senderId,
      direction: "inbound",
      source: "api",
      type,
      text,
      replyToExternalId,
      media,
      timestamp,
      raw: m,
    };
  }

  if (isObj(event.postback)) {
    const p = event.postback;
    return {
      channelType: "messenger",
      channelExternalId: recipientId,
      // Older payloads have no mid; synthesize a stable id so redeliveries dedupe.
      externalId: str(p.mid) ?? `postback.${senderId}.${String(event.timestamp)}`,
      contactExternalId: senderId,
      direction: "inbound",
      source: "api",
      type: "postback",
      text: str(p.title) ?? str(p.payload),
      timestamp,
      raw: p,
    };
  }

  return null;
}
