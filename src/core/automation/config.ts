import { z } from "zod";

// Shapes stored in automations.config (jsonb). Validated on read: a malformed row is
// skipped, never allowed to break message handling.

const text = z.string().trim().min(1).max(1000);

export const welcomeConfig = z.object({
  text,
  /** Send again when the customer comes back after this many idle hours. */
  idleHours: z.number().int().min(1).max(24 * 365).default(72),
});

/** A picture or video sent with a keyword reply (the reply text becomes its caption). Kept in MEDIA_DIR. */
export const keywordMedia = z.object({
  storageKey: z.string().regex(/^[0-9a-f]{32}\.[a-z0-9]{1,5}$/),
  mimeType: z.enum(["image/jpeg", "image/png", "video/mp4"]),
  fileName: z.string().min(1).max(120),
  sizeBytes: z.number().int().positive(),
});

export const keywordConfig = z.object({
  keywords: z.array(z.string().trim().min(1).max(100)).min(1).max(30),
  match: z.enum(["contains", "exact"]).default("contains"),
  reply: text,
  media: keywordMedia.optional(),
});

export const officeHoursConfig = z.object({ text });

export const DEFAULT_HANDOFF_TEXT = "ধন্যবাদ! আপনার প্রশ্নটি আমাদের একজন প্রতিনিধিকে জানানো হয়েছে, তিনি শীঘ্রই উত্তর দেবেন।";

export const aiConfig = z.object({
  /** Sent when the AI cannot help and a person must take over. */
  handoffText: text.default(DEFAULT_HANDOFF_TEXT),
  /** Cost/loop guard: more AI replies than this per conversation per hour become a handoff. */
  maxRepliesPerHour: z.number().int().min(1).max(60).default(6),
});

export const DEFAULT_CONSENT_TEXT = "সাইমুম শিল্পীগোষ্ঠীর নতুন কোর্স, ভর্তির তথ্য আর বিশেষ খবর মাঝে মাঝে WhatsApp-এ পাঠাতে পারি?";
/** Sent when a customer's voice message waits for a person (voice.ts). */
export const DEFAULT_VOICE_REPLY_TEXT = "আপনার ভয়েস মেসেজ পেয়েছি, একজন প্রতিনিধি শুনে উত্তর দেবেন। দ্রুত উত্তর পেতে প্রশ্নটা লিখেও পাঠাতে পারেন।";
export const DEFAULT_CONSENT_YES = "হ্যাঁ, পাঠান";
export const DEFAULT_CONSENT_NO = "না, ধন্যবাদ";
export const DEFAULT_CONSENT_HEADER = "নতুন কোর্স ও ভর্তির খবর";
export const DEFAULT_CONSENT_FOOTER = "যেকোনো সময় STOP লিখে বন্ধ করতে পারবেন";
export const DEFAULT_CONSENT_YES_REPLY = "ধন্যবাদ! এখন থেকে নতুন কোর্স ও ভর্তির খবর আপনাকে পাঠাব। বন্ধ করতে চাইলে যেকোনো সময় STOP লিখুন।";
export const DEFAULT_CONSENT_NO_REPLY = "ঠিক আছে, ধন্যবাদ! আমরা এমন খবর পাঠাব না।";
/** The question waits until the conversation has been quiet this long. */
export const DEFAULT_CONSENT_DELAY_MINUTES = 30;
export const MAX_CONSENT_DELAY_MINUTES = 12 * 60;

/** Button ids of the consent question; a tap comes back as an interactive reply with this id. */
export const CONSENT_YES_ID = "consent_yes";
export const CONSENT_NO_ID = "consent_no";

/** Meta: a reply button title is at most 20 characters. */
const buttonTitle = z.string().trim().min(1).max(20);

/** Meta: header and footer text of an interactive message are at most 60 characters. Empty = none. */
const shortLine = z.string().trim().max(60);

export const consentConfig = z.object({
  text: text.default(DEFAULT_CONSENT_TEXT),
  yes: buttonTitle.default(DEFAULT_CONSENT_YES),
  no: buttonTitle.default(DEFAULT_CONSENT_NO),
  header: shortLine.default(DEFAULT_CONSENT_HEADER),
  footer: shortLine.default(DEFAULT_CONSENT_FOOTER),
  /** Sent when the customer taps "yes" / "no". */
  yesReply: text.default(DEFAULT_CONSENT_YES_REPLY),
  noReply: text.default(DEFAULT_CONSENT_NO_REPLY),
  delayMinutes: z.number().int().min(0).max(MAX_CONSENT_DELAY_MINUTES).default(DEFAULT_CONSENT_DELAY_MINUTES),
});

/** "yes" / "no" when this WhatsApp message (its stored raw payload) is a tap on the consent buttons. */
export function consentTapOf(raw: unknown): "yes" | "no" | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { interactive?: { button_reply?: { id?: unknown } }; button?: { payload?: unknown } };
  const id = r.interactive?.button_reply?.id ?? r.button?.payload;
  return id === CONSENT_YES_ID ? "yes" : id === CONSENT_NO_ID ? "no" : null;
}

export type WelcomeConfig = z.infer<typeof welcomeConfig>;
export type KeywordConfig = z.infer<typeof keywordConfig>;
export type KeywordMedia = z.infer<typeof keywordMedia>;
export type OfficeHoursConfig = z.infer<typeof officeHoursConfig>;
export type AiConfig = z.infer<typeof aiConfig>;
export type ConsentConfig = z.infer<typeof consentConfig>;

export type Automation =
  | { id: string; kind: "welcome"; priority: number; channelId: string | null; config: WelcomeConfig }
  | { id: string; kind: "keyword"; priority: number; channelId: string | null; config: KeywordConfig }
  | { id: string; kind: "office_hours"; priority: number; channelId: string | null; config: OfficeHoursConfig }
  | { id: string; kind: "ai"; priority: number; channelId: string | null; config: AiConfig }
  | { id: string; kind: "consent"; priority: number; channelId: string | null; config: ConsentConfig };

interface Row {
  id: string;
  kind: "welcome" | "keyword" | "office_hours" | "ai" | "consent";
  priority: number;
  channelId: string | null;
  config: unknown;
}

/** Returns null for a row whose config is invalid. */
export function parseAutomation(row: Row): Automation | null {
  const base = { id: row.id, priority: row.priority, channelId: row.channelId };
  switch (row.kind) {
    case "welcome": {
      const c = welcomeConfig.safeParse(row.config);
      return c.success ? { ...base, kind: "welcome", config: c.data } : null;
    }
    case "keyword": {
      const c = keywordConfig.safeParse(row.config);
      return c.success ? { ...base, kind: "keyword", config: c.data } : null;
    }
    case "ai": {
      const c = aiConfig.safeParse(row.config ?? {});
      return c.success ? { ...base, kind: "ai", config: c.data } : null;
    }
    case "consent": {
      const c = consentConfig.safeParse(row.config ?? {});
      return c.success ? { ...base, kind: "consent", config: c.data } : null;
    }
    case "office_hours": {
      const c = officeHoursConfig.safeParse(row.config);
      return c.success ? { ...base, kind: "office_hours", config: c.data } : null;
    }
  }
}
