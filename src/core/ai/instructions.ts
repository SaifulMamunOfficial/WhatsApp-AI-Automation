import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// The admin's own notes for the AI (tone, layout, what to add to answers), e.g. "end with our phone
// number". Kept in app_meta (no migration). They shape the answer only: the strict rules in answer.ts
// (answer only from the knowledge base, hand over when unsure) always win.

export const MAX_AI_INSTRUCTIONS_CHARS = 2000;

const KEY = "ai_instructions";

/** Trimmed text ("" for none), or null when too long. */
export function parseAiInstructions(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
  return text.length > MAX_AI_INSTRUCTIONS_CHARS ? null : text;
}

export async function getAiInstructions(db: Db): Promise<string> {
  const [row] = await db.select({ value: schema.appMeta.value }).from(schema.appMeta).where(eq(schema.appMeta.key, KEY)).limit(1);
  return parseAiInstructions(row?.value) ?? "";
}

export async function setAiInstructions(db: Db, value: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const text = parseAiInstructions(value);
  if (text === null) return { ok: false, error: "AI-র নির্দেশনা সর্বোচ্চ ২০০০ অক্ষর।" };
  await db
    .insert(schema.appMeta)
    .values({ key: KEY, value: text })
    .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: text, updatedAt: new Date() } });
  return { ok: true };
}
