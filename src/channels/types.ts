// Channel-neutral types. Inbox, automation and AI code depend only on these;
// every channel-specific rule lives inside an adapter (src/channels/<name>/).

export type ChannelType = "whatsapp" | "messenger";

/** Where a message originated. Matches messages.source in the DB. */
export type MessageSource = "api" | "phone_app" | "page_inbox" | "history";

export type MessageDirection = "inbound" | "outbound";

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";

/** A file attached to a message, to be downloaded and stored by us (provider links expire quickly). */
export interface MediaRef {
  /** "whatsapp_id": a Cloud API media id (needs the channel token). "url": a direct link (Messenger). */
  kind: "whatsapp_id" | "url";
  ref: string;
  mimeType?: string;
  fileName?: string;
}

export interface NormalizedMessage {
  channelType: ChannelType;
  /** Provider id of our channel: WhatsApp phone_number_id / Facebook Page id. Maps to channels.external_id. */
  channelExternalId: string;
  /** wamid (WhatsApp) or mid (Messenger). Unique; used for idempotency. */
  externalId: string;
  /** Customer identity on this channel: WhatsApp number (digits) or Facebook PSID. */
  contactExternalId: string;
  /** WhatsApp: the customer's business-scoped user id, when Meta sent one (may equal contactExternalId). */
  contactBsuid?: string;
  contactName?: string;
  direction: MessageDirection;
  source: MessageSource;
  /** Provider message type, e.g. "text", "image", "audio", "unsupported". */
  type: string;
  /** Text, caption, or button/list reply title. Undefined for pure media. */
  text?: string;
  /** Provider id (wamid / mid) of the message this one quotes, when it is a reply to a specific message. */
  replyToExternalId?: string;
  /** Id of the button/list row the customer tapped (WhatsApp interactive reply or template quick-reply payload). */
  replyId?: string;
  /** Provider timestamp. */
  timestamp: Date;
  /** Delivery state when the provider reports it with the message (history import). Defaults to "sent". */
  status?: DeliveryStatus | "pending";
  /** The attached file, for image/audio/video/document/sticker messages. */
  media?: MediaRef;
  /** Raw provider message object for debugging; never shown to users. */
  raw?: unknown;
}

export interface StatusUpdate {
  channelType: ChannelType;
  channelExternalId: string;
  /** Id of the outbound message this status is about. */
  externalId: string;
  status: DeliveryStatus;
  timestamp: Date;
  error?: string;
}

/** One thread of a WhatsApp Coexistence history chunk (a past 1:1 chat). */
export interface HistoryThread {
  /** The customer: phone number, or business-scoped user id when the number is hidden. */
  contactExternalId: string;
  contactBsuid?: string;
  contactName?: string;
  messages: NormalizedMessage[];
}

/**
 * A piece of the one-time history import. Chunks can arrive out of order and in several
 * phases (0: day 0-1, 1: day 1-90, 2: day 90-180); progress 100 means the import is done.
 */
export interface HistoryChunk {
  channelType: ChannelType;
  channelExternalId: string;
  phase: number;
  chunkOrder: number;
  progress: number;
  threads: HistoryThread[];
  /** Set when the business declined to share history (Meta error 2593109) or Meta reported a failure. */
  error?: { code?: number; message: string; declined: boolean };
}

/** A contact added/removed in the WhatsApp Business App on the phone (Coexistence state sync). */
export interface ContactSyncEvent {
  channelType: ChannelType;
  channelExternalId: string;
  action: "add" | "remove";
  contactExternalId: string;
  contactBsuid?: string;
  fullName?: string;
  firstName?: string;
  timestamp: Date;
}

/** A template status change reported by Meta (message_template_status_update). */
export interface TemplateStatusEvent {
  wabaId: string;
  metaTemplateId?: string;
  name?: string;
  language?: string;
  /** Meta event, e.g. APPROVED, REJECTED, PAUSED, DISABLED. */
  event: string;
  reason?: string;
}

/**
 * WhatsApp: something that links a customer's identifiers. Meta sends these when a user changes
 * their number or BSUID (system messages), or shares their number by tapping our
 * "request contact info" button.
 */
export interface IdentityChange {
  channelType: ChannelType;
  channelExternalId: string;
  kind: "number_changed" | "bsuid_changed" | "number_shared";
  /** The id we may already know the customer by (old BSUID, or the BSUID that shared a number). */
  previousBsuid?: string;
  /** The customer's current BSUID. */
  bsuid?: string;
  /** The customer's current phone number, when Meta included it. */
  phone?: string;
}

/**
 * A message changed after it was sent: the customer (or, from the phone, the business) edited its
 * text/caption, or deleted ("revoked") it. Applied to the original message, never shown as a new one.
 * WhatsApp: incoming `type: "edit"` / `"revoke"` (Coexistence only). Messenger: `message_edit`.
 */
export interface MessageChange {
  channelType: ChannelType;
  channelExternalId: string;
  /** wamid / mid of the message that changed. */
  originalExternalId: string;
  kind: "edit" | "delete";
  /** The new text or caption (edit only). */
  text?: string;
  timestamp: Date;
}

export interface WebhookEvents {
  messages: NormalizedMessage[];
  statuses: StatusUpdate[];
  /** Edits and deletions of earlier messages. */
  changes?: MessageChange[];
  identityChanges?: IdentityChange[];
  /** Present only for WhatsApp Coexistence webhooks. */
  history?: HistoryChunk[];
  contactSync?: ContactSyncEvent[];
  templateStatus?: TemplateStatusEvent[];
}

export interface SendTextInput {
  /** Provider id of our channel (phone_number_id / Page id). */
  channelExternalId: string;
  /** Decrypted access token. Never log it. */
  accessToken: string;
  /** Phone number, PSID, or (WhatsApp) a BSUID. */
  to: string;
  text: string;
  /** Messenger only: send outside the 24h window as a human agent. */
  humanAgent?: boolean;
  /** Quote this message (provider id: wamid / mid): sent as a reply to it on the channel. */
  replyToExternalId?: string;
}

/** One image to send (JPEG or PNG). The adapter uploads it to the provider, then sends it. */
/** Files we can send: JPEG/PNG pictures and MP4 video (WhatsApp: 5 MB / 16 MB). */
/** Pictures, MP4 video, and voice/audio (Ogg Opus is WhatsApp's voice-note format; MP4/AAC is what Safari records). */
export type OutgoingMediaMime = "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "audio/ogg" | "audio/mp4";
/** image/webp is only ever sent as a WhatsApp sticker. */

export interface SendImageInput {
  channelExternalId: string;
  /** Decrypted access token. Never log it. */
  accessToken: string;
  to: string;
  bytes: Uint8Array;
  /** A picture, an MP4 video or a voice recording (sent as that message type; same rules otherwise). */
  mimeType: OutgoingMediaMime;
  fileName: string;
  /** WhatsApp only: the text shown under the picture or video (audio has none). */
  caption?: string;
  /** Messenger only: send outside the 24h window as a human agent. */
  humanAgent?: boolean;
  /** Quote this message (provider id: wamid / mid): sent as a reply to it on the channel. */
  replyToExternalId?: string;
}
export interface SendResult {
  externalId: string;
}

export interface ChannelAdapter {
  readonly type: ChannelType;
  /** Verify the webhook signature (X-Hub-Signature-256) over the raw body. */
  verifySignature(rawBody: string, signatureHeader: string | null): boolean;
  /** Parse a webhook payload. Must not throw on unknown events; returns nothing for them. */
  parseWebhook(payload: unknown): WebhookEvents;
  sendText(input: SendTextInput): Promise<SendResult>;
  sendImage(input: SendImageInput): Promise<SendResult>;
}
