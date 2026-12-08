import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// The bot's display name: shown on its messages in the inbox and used by the AI to introduce itself.
// Kept in app_meta (no migration); admins change it on the automations settings page.

export const DEFAULT_BOT_NAME = "Morujhor (Office Assistant)";
export const MAX_BOT_NAME_CHARS = 60;

const KEY = "bot_name";

export function parseBotName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_BOT_NAME_CHARS) return null;
  return name;
}

export async function getBotName(db: Db): Promise<string> {
  const [row] = await db.select({ value: schema.appMeta.value }).from(schema.appMeta).where(eq(schema.appMeta.key, KEY)).limit(1);
  return parseBotName(row?.value) ?? DEFAULT_BOT_NAME;
}

export async function setBotName(db: Db, name: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const n = parseBotName(name);
  if (n === null) return { ok: false, error: "bot-এর নাম ১ থেকে ৬০ অক্ষরের মধ্যে দিন।" };
  await db
    .insert(schema.appMeta)
    .values({ key: KEY, value: n })
    .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: n, updatedAt: new Date() } });
  return { ok: true };
}
