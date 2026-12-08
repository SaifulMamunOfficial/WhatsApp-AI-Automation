import type {
  DeliveryStatus,
  HistoryChunk,
  HistoryThread,
  IdentityChange,
  MessageChange,
  NormalizedMessage,
  StatusUpdate,
  WebhookEvents,
} from "../types";

// Parses WhatsApp Cloud API webhooks (object: whatsapp_business_account).
// Defensive by design: unknown shapes are skipped, never thrown on, so a new Meta
// field can never make the webhook endpoint fail.

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function toDate(ts: unknown): Date {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

/** Text to show for a message: body, caption, or the title of a button/list reply. */
function extractText(msg: Obj): string | undefined {
  const type = str(msg.type);
  if (!type) return undefined;
  const content = msg[type];
  if (!isObj(content)) return undefined;

  switch (type) {
    case "text":
      return str(content.body);
    case "image":
    case "video":
    case "document":
      return str(content.caption);
    case "button":
      return str(content.text);
    case "reaction":
      // The emoji; empty when the reaction was taken back. The target is reaction.message_id (kept in raw).
      return str(content.emoji);
    case "interactive": {
      const reply = isObj(content.button_reply) ? content.button_reply : content.list_reply;
      return isObj(reply) ? str(reply.title) : undefined;
    }
    default:
      return undefined;
  }
}

/** Id of a tapped reply button / list row, or a template quick-reply button's payload. */
function extractReplyId(msg: Obj): string | undefined {
  if (isObj(msg.interactive)) {
    const reply = isObj(msg.interactive.button_reply) ? msg.interactive.button_reply : msg.interactive.list_reply;
    return isObj(reply) ? str(reply.id) : undefined;
  }
  return isObj(msg.button) ? str(msg.button.payload) : undefined;
}

const MEDIA_TYPES: ReadonlySet<string> = new Set(["image", "audio", "video", "document", "sticker"]);

/** The Cloud API media id (and type/file name) of a media message, or undefined. */
export function extractMedia(msg: Obj): NormalizedMessage["media"] {
  const type = str(msg.type);
  if (!type || !MEDIA_TYPES.has(type)) return undefined;
  const content = msg[type];
  if (!isObj(content)) return undefined;
  const ref = str(content.id);
  if (!ref) return undefined;
  return { kind: "whatsapp_id", ref, mimeType: str(content.mime_type), fileName: str(content.filename) };
}

const STATUSES: ReadonlySet<string> = new Set(["sent", "delivered", "read", "failed"]);

export function parseWhatsAppWebhook(payload: unknown): WebhookEvents {
  const out: WebhookEvents = { messages: [], statuses: [] };
  if (!isObj(payload) || payload.object !== "whatsapp_business_account") return out;

  for (const entry of arr(payload.entry)) {
    if (!isObj(entry)) continue;
    for (const change of arr(entry.changes)) {
      if (!isObj(change) || !isObj(change.value)) continue;
      const value = change.value;
      const field = str(change.field);
      // Template status changes are WABA-level: no phone_number_id, the account id is the entry id.
      if (field === "message_template_status_update") {
        parseTemplateStatus(value, str(entry.id), out);
        continue;
      }
      const channelExternalId = isObj(value.metadata) ? str(value.metadata.phone_number_id) : undefined;
      if (!channelExternalId) continue;

      if (field === "messages") {
        parseInbound(value, channelExternalId, out);
        parseStatuses(value, channelExternalId, out);
      } else if (field === "smb_message_echoes") {
        parseEchoes(value, channelExternalId, out);
      } else if (field === "history") {
        parseHistory(value, channelExternalId, out);
      } else if (field === "smb_app_state_sync") {
        parseStateSync(value, channelExternalId, out);
      }
    }
  }
  return out;
}

function parseTemplateStatus(value: Obj, wabaId: string | undefined, out: WebhookEvents) {
  const event = str(value.event);
  if (!wabaId || !event) return;
  (out.templateStatus ??= []).push({
    wabaId,
    metaTemplateId: value.message_template_id !== undefined ? String(value.message_template_id) : undefined,
    name: str(value.message_template_name),
    language: str(value.message_template_language),
    event,
    reason: str(value.reason),
  });
}

// --- WhatsApp Coexistence -------------------------------------------------------------

const HISTORY_STATUS: Record<string, NormalizedMessage["status"]> = {
  sent: "sent",
  delivered: "delivered",
  read: "read",
  played: "read",
  pending: "pending",
  error: "failed",
};

/** Error code Meta sends when the business declines to share chat history. */
export const HISTORY_DECLINED_CODE = 2593109;

function parseHistory(value: Obj, channelExternalId: string, out: WebhookEvents) {
  for (const h of arr(value.history)) {
    if (!isObj(h)) continue;
    const meta = isObj(h.metadata) ? h.metadata : {};
    const chunk: HistoryChunk = {
      channelType: "whatsapp",
      channelExternalId,
      phase: Number(meta.phase) || 0,
      chunkOrder: Number(meta.chunk_order) || 0,
      progress: Number(meta.progress) || 0,
      threads: [],
    };

    const firstError = arr(h.errors).find(isObj);
    if (firstError) {
      const code = firstError.code !== undefined ? Number(firstError.code) : undefined;
      chunk.error = {
        code,
        message: str(firstError.message) ?? str(firstError.title) ?? "history sync error",
        declined: code === HISTORY_DECLINED_CODE,
      };
    }

    for (const t of arr(h.threads)) {
      if (!isObj(t)) continue;
      const ctx = isObj(t.context) ? t.context : {};
      // The thread id is the customer's phone number; fall back to the BSUID.
      const contactExternalId = str(t.id) ?? str(ctx.wa_id) ?? str(ctx.user_id);
      if (!contactExternalId) continue;

      const contactBsuid = str(ctx.user_id);
      const thread: HistoryThread = { contactExternalId, contactBsuid, messages: [] };
      for (const m of arr(t.messages)) {
        if (!isObj(m)) continue;
        const id = str(m.id);
        const type = str(m.type);
        if (!id || !type) continue;

        // `from` is the customer for messages they sent, and the business for ours.
        const from = str(m.from);
        const fromCustomer = !!from && [contactExternalId, str(ctx.wa_id), str(ctx.user_id)].includes(from);
        const status = isObj(m.history_context) ? str(m.history_context.status) : undefined;

        thread.messages.push({
          channelType: "whatsapp",
          channelExternalId,
          externalId: id,
          contactExternalId,
          contactBsuid,
          direction: fromCustomer ? "inbound" : "outbound",
          source: "history",
          type,
          text: extractText(m),
          replyToExternalId: quotedId(m),
          timestamp: toDate(m.timestamp),
          status: status ? HISTORY_STATUS[status] : undefined,
          raw: m,
        });
      }
      chunk.threads.push(thread);
    }

    (out.history ??= []).push(chunk);
  }
}

// Contacts added/removed in the Business App. Meta documents only "add" (which also covers
// edits) and "remove".
function parseStateSync(value: Obj, channelExternalId: string, out: WebhookEvents) {
  for (const s of arr(value.state_sync)) {
    if (!isObj(s) || s.type !== "contact" || !isObj(s.contact)) continue;
    const action = str(s.action);
    if (action !== "add" && action !== "remove") continue;

    const c = s.contact;
    const contactExternalId = str(c.phone_number) ?? str(c.user_id);
    if (!contactExternalId) continue;

    const meta = isObj(s.metadata) ? s.metadata : {};
    (out.contactSync ??= []).push({
      channelType: "whatsapp",
      channelExternalId,
      action,
      contactExternalId,
      contactBsuid: str(c.user_id),
      fullName: str(c.full_name),
      firstName: str(c.first_name),
      timestamp: toDate(meta.timestamp),
    });
  }
}

function parseInbound(value: Obj, channelExternalId: string, out: WebhookEvents) {
  // Map both phone number (wa_id) and BSUID (user_id) to the profile name, and phone -> BSUID.
  const names = new Map<string, string>();
  const bsuidOf = new Map<string, string>();
  for (const c of arr(value.contacts)) {
    if (!isObj(c)) continue;
    const waId = str(c.wa_id);
    const userId = str(c.user_id);
    if (waId && userId) bsuidOf.set(waId, userId);
    const name = isObj(c.profile) ? str(c.profile.name) : undefined;
    if (!name) continue;
    for (const key of [waId, userId]) if (key) names.set(key, name);
  }

  for (const m of arr(value.messages)) {
    if (!isObj(m)) continue;
    const id = str(m.id);
    const type = str(m.type);

    // A user changed their number or BSUID: not a message, only a link between old and new ids.
    if (type === "system") {
      const change = parseSystemChange(m, channelExternalId);
      if (change) (out.identityChanges ??= []).push(change);
      continue;
    }

    // An edit or deletion of an earlier message: changes that message, is not a new one.
    if (type === "edit" || type === "revoke") {
      const change = parseChange(m, channelExternalId);
      if (change) (out.changes ??= []).push(change);
      continue;
    }

    // Phone number when available; business-scoped user id when the user hides their number.
    const from = str(m.from) ?? str(m.from_user_id);
    if (!id || !from || !type) continue;
    // Reactions are stored (type "reaction", body = emoji) but never shown as a message of their own:
    // the inbox pins them to the message they react to, and ingest leaves the conversation untouched.
    const contactBsuid = str(m.from_user_id) ?? bsuidOf.get(from);

    // The customer tapped our "share your number" button: link their BSUID to that number.
    const shared = type === "contacts" ? sharedPhone(m) : undefined;
    if (shared && contactBsuid) {
      (out.identityChanges ??= []).push({ channelType: "whatsapp", channelExternalId, kind: "number_shared", previousBsuid: contactBsuid, bsuid: contactBsuid, phone: shared });
    }

    const message: NormalizedMessage = {
      channelType: "whatsapp",
      channelExternalId,
      externalId: id,
      contactExternalId: from,
      contactBsuid,
      contactName: names.get(from) ?? (contactBsuid ? names.get(contactBsuid) : undefined),
      direction: "inbound",
      source: "api",
      type,
      text: shared ? `+${shared}` : extractText(m),
      replyId: extractReplyId(m),
      replyToExternalId: quotedId(m),
      media: extractMedia(m),
      timestamp: toDate(m.timestamp),
      raw: m,
    };
    out.messages.push(message);
  }
}

/**
 * System messages about a changed identifier (Meta BSUID docs): inside `system`,
 * `type` is "user_changed_number" (new number; `wa_id` set unless the user hides it) or
 * "user_changed_user_id" (new BSUID, no number), with `user_id` (new) and `previous_user_id` (old).
 */
function parseSystemChange(m: Obj, channelExternalId: string): IdentityChange | undefined {
  const s = isObj(m.system) ? m.system : undefined;
  if (!s) return undefined;
  const kind = str(s.type) === "user_changed_number" ? "number_changed" : str(s.type) === "user_changed_user_id" ? "bsuid_changed" : undefined;
  const previousBsuid = str(s.previous_user_id);
  const bsuid = str(s.user_id);
  if (!kind || !previousBsuid || !bsuid) return undefined;
  const phone = str(s.wa_id);
  return { channelType: "whatsapp", channelExternalId, kind, previousBsuid, bsuid, phone: phone && /^\d{8,15}$/.test(phone) ? phone : undefined };
}

/** The number a customer shared by tapping a "request contact info" button (origin "contact_request"). */
function sharedPhone(m: Obj): string | undefined {
  for (const c of arr(m.contacts)) {
    if (!isObj(c) || str(c.origin) !== "contact_request") continue;
    for (const p of arr(c.phones)) {
      if (!isObj(p)) continue;
      const digits = (str(p.wa_id) ?? str(p.phone) ?? "").replace(/\D/g, "");
      if (/^\d{8,15}$/.test(digits)) return digits;
    }
  }
  return undefined;
}

function parseStatuses(value: Obj, channelExternalId: string, out: WebhookEvents) {
  for (const s of arr(value.statuses)) {
    if (!isObj(s)) continue;
    const id = str(s.id);
    const status = str(s.status);
    if (!id || !status || !STATUSES.has(status)) continue;

    let error: string | undefined;
    const firstError = arr(s.errors).find(isObj);
    if (firstError) {
      const code = firstError.code !== undefined ? String(firstError.code) : "";
      error = [code, str(firstError.title) ?? str(firstError.message)].filter(Boolean).join(" ");
    }

    const update: StatusUpdate = {
      channelType: "whatsapp",
      channelExternalId,
      externalId: id,
      status: status as DeliveryStatus,
      timestamp: toDate(s.timestamp),
      error,
    };
    out.statuses.push(update);
  }
}

// Messages sent from the WhatsApp Business App on the phone (Coexistence).
function parseEchoes(value: Obj, channelExternalId: string, out: WebhookEvents) {
  for (const m of arr(value.message_echoes)) {
    if (!isObj(m)) continue;
    const id = str(m.id);
    // `to` can be missing; fall back to the business-scoped id.
    const to = str(m.to) ?? str(m.to_user_id);
    const type = str(m.type);
    if (type === "edit" || type === "revoke") {
      // Assumed: Meta's docs do not say whether phone-app edits are echoed, or in what shape.
      const change = parseChange(m, channelExternalId);
      if (change) (out.changes ??= []).push(change);
      continue;
    }
    if (!id || !to || !type) continue;

    out.messages.push({
      channelType: "whatsapp",
      channelExternalId,
      externalId: id,
      contactExternalId: to,
      contactBsuid: str(m.to_user_id),
      direction: "outbound",
      source: "phone_app",
      type,
      text: extractText(m),
      replyToExternalId: quotedId(m),
      media: extractMedia(m),
      timestamp: toDate(m.timestamp),
      raw: m,
    });
  }
}

/**
 * `type: "edit"`: `edit: { original_message_id, message: { type, text | image{caption} | … } }`;
 * `type: "revoke"`: `revoke: { original_message_id }` (Meta webhook reference, Coexistence only).
 */
function parseChange(m: Obj, channelExternalId: string): MessageChange | undefined {
  const type = str(m.type);
  const body = type === "edit" ? m.edit : m.revoke;
  if (!isObj(body)) return undefined;
  const originalExternalId = str(body.original_message_id);
  if (!originalExternalId) return undefined;
  const base = { channelType: "whatsapp" as const, channelExternalId, originalExternalId, timestamp: toDate(m.timestamp) };
  if (type === "revoke") return { ...base, kind: "delete" };
  const text = isObj(body.message) ? extractText(body.message) : undefined;
  return text === undefined ? undefined : { ...base, kind: "edit", text };
}

/**
 * The wamid a message quotes (`context.id`, "reply to a message"). A forwarded message also carries
 * `context` (`forwarded: true`) but without an id, so it is not a reply.
 */
function quotedId(m: Obj): string | undefined {
  return isObj(m.context) ? str(m.context.id) : undefined;
}
