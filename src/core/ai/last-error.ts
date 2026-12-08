import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// The last time the bot's AI call failed, kept so admins can see why without server logs.
// Shown on the Configuration page. The message never contains the API key (see providers.ts).

const KEY = "ai_last_error";
const MAX_CHARS = 300;

export interface AiLastError {
  at: string; // ISO time
  provider: string;
  error: string;
}

export async function recordAiError(db: Db, provider: string, error: string, now = new Date()): Promise<void> {
  const value = JSON.stringify({ at: now.toISOString(), provider, error: error.slice(0, MAX_CHARS) } satisfies AiLastError);
  await db
    .insert(schema.appMeta)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: schema.appMeta.key, set: { value, updatedAt: now } });
}

export async function getLastAiError(db: Db): Promise<AiLastError | null> {
  const [row] = await db.select({ value: schema.appMeta.value }).from(schema.appMeta).where(eq(schema.appMeta.key, KEY)).limit(1);
  if (!row?.value) return null;
  try {
    const v = JSON.parse(row.value) as Partial<AiLastError>;
    return typeof v.at === "string" && typeof v.error === "string" ? { at: v.at, provider: String(v.provider ?? ""), error: v.error } : null;
  } catch {
    return null;
  }
}
