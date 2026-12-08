// WhatsApp sometimes delivers a customer's message without its content: `type: "unsupported"` with
// `errors[0].code` and `unsupported.type` (Meta webhook reference, "unsupported"). The two documented
// codes:
//   131060 "This message is currently unavailable": typically a customer's FIRST message to a number
//          connected through the WhatsApp Business app (Coexistence). The text is on the phone app.
//   131051 "Message type unknown": a kind of message the Cloud API does not support (poll, edit, ...).
// Pure functions: used by the inbox (what to show staff) and the AI (what to tell the model).

export interface UnsupportedInfo {
  code: number | null;
  /** Meta's `unsupported.type`, e.g. "poll_creation"; null when absent. */
  kind: string | null;
}

/** Reads code and kind from a stored raw WhatsApp message (null-safe for any shape). */
export function unsupportedInfo(raw: unknown): UnsupportedInfo {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const first = Array.isArray(obj.errors) ? (obj.errors[0] as Record<string, unknown> | undefined) : undefined;
  const code = first && first.code !== undefined && Number.isFinite(Number(first.code)) ? Number(first.code) : null;
  const u = obj.unsupported;
  const kind = typeof u === "object" && u !== null && typeof (u as Record<string, unknown>).type === "string" ? ((u as Record<string, unknown>).type as string) : null;
  return { code, kind: kind && /^[a-z_]{1,40}$/.test(kind) ? kind : null };
}

export const UNAVAILABLE_FIRST_MESSAGE = 131060;

/**
 * What staff see in place of the message (Bengali; translated in the UI). The kind, when given, is
 * Meta's own English word and is shown as it is.
 */
export function unsupportedLabel(info: UnsupportedInfo): { text: string; kind?: string } {
  if (info.code === UNAVAILABLE_FIRST_MESSAGE) return { text: "WhatsApp এই প্রথম মেসেজের লেখা পাঠায়নি। ফোনের WhatsApp Business অ্যাপে দেখুন।" };
  if (info.kind) return { text: "এই ধরনের মেসেজ WhatsApp API দেখায় না। ফোনের WhatsApp Business অ্যাপে দেখুন।", kind: info.kind };
  return { text: "অসমর্থিত মেসেজ" };
}

