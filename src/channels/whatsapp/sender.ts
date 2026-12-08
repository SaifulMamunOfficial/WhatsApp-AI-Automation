import type { SendImageInput, SendResult, SendTextInput } from "../types";
import { recipientFields } from "./recipient";

export class WhatsAppSendError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
  ) {
    super(message);
    this.name = "WhatsAppSendError";
  }
}

export interface WhatsAppSenderOptions {
  graphVersion?: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Sends a free-form text message via the Cloud API. Only valid inside the 24h
 * customer-service window; outside it a template is required (step 12).
 * The access token is only ever put in the Authorization header, never in errors or logs.
 */
export async function sendWhatsAppText(
  input: SendTextInput,
  opts: WhatsAppSenderOptions = {},
): Promise<SendResult> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const doFetch = opts.fetchImpl ?? fetch;

  const res = await doFetch(`https://graph.facebook.com/${version}/${encodeURIComponent(input.channelExternalId)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipientFields(input.to),
      // A contextual reply: WhatsApp shows the quoted message on top of ours.
      ...(input.replyToExternalId ? { context: { message_id: input.replyToExternalId } } : {}),
      type: "text",
      // A link in the text gets WhatsApp's preview card (title/picture of the page).
      text: { body: input.text, preview_url: /https?:\/\/\S/i.test(input.text) },
    }),
  });

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  const body = (json ?? {}) as {
    messages?: { id?: string }[];
    error?: { message?: string; code?: number };
  };

  if (!res.ok) {
    throw new WhatsAppSendError(
      body.error?.message ?? `WhatsApp send failed with HTTP ${res.status}`,
      res.status,
      body.error?.code,
    );
  }
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError("WhatsApp response had no message id", res.status);
  return { externalId: id };
}

/**
 * Sends a "share your phone number" button (interactive `request_contact_info`, Meta BSUID docs).
 * For users who hide their number behind a username; when they tap it, Meta sends a `contacts`
 * message with origin "contact_request". Free-form, so only inside the 24h window.
 * NOT yet verified against the live Cloud API.
 */
export async function sendWhatsAppContactRequest(
  input: Omit<SendTextInput, "humanAgent">,
  opts: WhatsAppSenderOptions = {},
): Promise<SendResult> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const res = await (opts.fetchImpl ?? fetch)(`https://graph.facebook.com/${version}/${encodeURIComponent(input.channelExternalId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipientFields(input.to),
      type: "interactive",
      interactive: { type: "request_contact_info", body: { text: input.text }, action: { name: "request_contact_info" } },
    }),
  });
  const body = ((await res.json().catch(() => undefined)) ?? {}) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok) throw new WhatsAppSendError(body.error?.message ?? `WhatsApp send failed with HTTP ${res.status}`, res.status, body.error?.code);
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError("WhatsApp response had no message id", res.status);
  return { externalId: id };
}

/**
 * Reacts to a message with an emoji (an empty emoji takes the reaction away). Like any free-form
 * message, only inside the 24h window. NOT yet verified against the live Cloud API.
 */
export async function sendWhatsAppReaction(
  input: { channelExternalId: string; accessToken: string; to: string; messageId: string; emoji: string },
  opts: WhatsAppSenderOptions = {},
): Promise<SendResult> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const res = await (opts.fetchImpl ?? fetch)(`https://graph.facebook.com/${version}/${encodeURIComponent(input.channelExternalId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipientFields(input.to),
      type: "reaction",
      reaction: { message_id: input.messageId, emoji: input.emoji },
    }),
  });
  const body = ((await res.json().catch(() => undefined)) ?? {}) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok) throw new WhatsAppSendError(body.error?.message ?? `WhatsApp send failed with HTTP ${res.status}`, res.status, body.error?.code);
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError("WhatsApp response had no message id", res.status);
  return { externalId: id };
}

/**
 * Sends a text with up to 3 quick-reply buttons (interactive "button"). A tap comes back as an
 * inbound interactive message whose button_reply.id is the button id. Free-form: 24h window only.
 */
export async function sendWhatsAppButtons(
  input: Omit<SendTextInput, "humanAgent"> & { buttons: { id: string; title: string }[]; header?: string; footer?: string },
  opts: WhatsAppSenderOptions = {},
): Promise<SendResult> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const res = await (opts.fetchImpl ?? fetch)(`https://graph.facebook.com/${version}/${encodeURIComponent(input.channelExternalId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipientFields(input.to),
      type: "interactive",
      interactive: {
        type: "button",
        ...(input.header ? { header: { type: "text", text: input.header } } : {}),
        body: { text: input.text },
        ...(input.footer ? { footer: { text: input.footer } } : {}),
        action: { buttons: input.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) },
      },
    }),
  });
  const body = ((await res.json().catch(() => undefined)) ?? {}) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok) throw new WhatsAppSendError(body.error?.message ?? `WhatsApp send failed with HTTP ${res.status}`, res.status, body.error?.code);
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError("WhatsApp response had no message id", res.status);
  return { externalId: id };
}

/** `{type:"image", image:{…}}`, `{type:"video", video:{…}}` or `{type:"audio", audio:{id}}` (audio takes no caption). */
function mediaPart(mime: string, media: { id: string; caption?: string }) {
  if (mime.startsWith("audio/")) return { type: "audio", audio: { id: media.id } };
  if (mime === "image/webp") return { type: "sticker", sticker: { id: media.id } };
  return mime.startsWith("video/") ? { type: "video", video: media } : { type: "image", image: media };
}

/**
 * Sends a picture or an MP4 video: first uploads the file to Meta (POST /{phone-number-id}/media, multipart), then
 * sends an image message that points at the returned media id. Free-form, so only inside the 24h
 * window like text. NOT yet verified against the live Cloud API (written from Meta's documented shape).
 */
export async function sendWhatsAppImage(input: SendImageInput, opts: WhatsAppSenderOptions = {}): Promise<SendResult> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const doFetch = opts.fetchImpl ?? fetch;
  const base = `https://graph.facebook.com/${version}/${encodeURIComponent(input.channelExternalId)}`;

  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", input.mimeType);
  form.append("file", new Blob([input.bytes as BlobPart], { type: input.mimeType }), input.fileName);
  const up = await doFetch(`${base}/media`, { method: "POST", headers: { Authorization: `Bearer ${input.accessToken}` }, body: form });
  const upBody = ((await up.json().catch(() => undefined)) ?? {}) as { id?: string; error?: { message?: string; code?: number } };
  if (!up.ok) throw new WhatsAppSendError(upBody.error?.message ?? `WhatsApp media upload failed with HTTP ${up.status}`, up.status, upBody.error?.code);
  if (!upBody.id) throw new WhatsAppSendError("WhatsApp media upload returned no id", up.status);

  const res = await doFetch(`${base}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipientFields(input.to),
      ...(input.replyToExternalId ? { context: { message_id: input.replyToExternalId } } : {}),
      ...mediaPart(input.mimeType, { id: upBody.id, ...(input.caption ? { caption: input.caption } : {}) }),
    }),
  });
  const body = ((await res.json().catch(() => undefined)) ?? {}) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
  if (!res.ok) throw new WhatsAppSendError(body.error?.message ?? `WhatsApp image send failed with HTTP ${res.status}`, res.status, body.error?.code);
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError("WhatsApp response had no message id", res.status);
  return { externalId: id };
}
