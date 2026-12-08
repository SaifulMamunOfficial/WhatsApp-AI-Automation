import { inArray } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";
import { DEFAULT_VOICE_REPLY_TEXT } from "./config";

// Voice messages: the AI only reads text, so a voice message waits for a person. It is flagged
// "needs a human" for staff and the customer is told once (until a person writes) that someone will
// listen. Admin settings live in app_meta (no migration).

export { DEFAULT_VOICE_REPLY_TEXT };
export const MAX_VOICE_REPLY_CHARS = 1000;

const TEXT_KEY = "voice_reply_text";
const ENABLED_KEY = "voice_reply_enabled";

export interface VoiceReplySettings {
  enabled: boolean;
  text: string;
}

/** A customer's voice note / audio clip (WhatsApp voice notes arrive as type "audio"). */
export function isVoiceMessage(type: string): boolean {
  return type === "audio";
}

export async function getVoiceReplySettings(db: Db): Promise<VoiceReplySettings> {
  const rows = await db
    .select({ key: schema.appMeta.key, value: schema.appMeta.value })
    .from(schema.appMeta)
    .where(inArray(schema.appMeta.key, [TEXT_KEY, ENABLED_KEY]));
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const text = typeof get(TEXT_KEY) === "string" ? String(get(TEXT_KEY)).trim() : "";
  return { enabled: get(ENABLED_KEY) !== "false", text: text || DEFAULT_VOICE_REPLY_TEXT };
}

export async function setVoiceReplySettings(db: Db, input: { enabled: boolean; text: unknown }): Promise<{ ok: true } | { ok: false; error: string }> {
  const text = typeof input.text === "string" ? input.text.replace(/\r\n/g, "\n").trim() : "";
  if (!text || text.length > MAX_VOICE_REPLY_CHARS) return { ok: false, error: "ভয়েস মেসেজের উত্তর ১–১০০০ অক্ষরের হতে হবে।" };
  for (const [key, value] of [
    [TEXT_KEY, text],
    [ENABLED_KEY, input.enabled ? "true" : "false"],
  ] as const) {
    await db.insert(schema.appMeta).values({ key, value }).onConflictDoUpdate({ target: schema.appMeta.key, set: { value, updatedAt: new Date() } });
  }
  return { ok: true };
}

