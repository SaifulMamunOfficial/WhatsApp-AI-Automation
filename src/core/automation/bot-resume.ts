import { and, eq, isNull, lte, or } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// A human reply (CRM / phone app / Page inbox) pauses the bot in that conversation so it does not
// talk over staff. Without an end, almost every old customer would never get a bot reply again.
// So the pause lapses once our side has been silent for N hours: the customer's next message is
// answered by the bot again. A conversation flagged "needs a human" (AI handoff) stays paused.

export const DEFAULT_BOT_RESUME_HOURS = 12;
/** 0 = never resume by itself (the old behaviour: only the "Turn the bot back on" button). */
export const MAX_BOT_RESUME_HOURS = 24 * 30;

const KEY = "bot_resume_hours";
const HOUR = 60 * 60 * 1000;

export function parseResumeHours(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_BOT_RESUME_HOURS) return null;
  return n;
}

export async function getBotResumeHours(db: Db): Promise<number> {
  const [row] = await db.select({ value: schema.appMeta.value }).from(schema.appMeta).where(eq(schema.appMeta.key, KEY)).limit(1);
  return parseResumeHours(row?.value) ?? DEFAULT_BOT_RESUME_HOURS;
}

export async function setBotResumeHours(db: Db, hours: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const n = parseResumeHours(hours);
  if (n === null) return { ok: false, error: "ঘণ্টা ০ থেকে ৭২০-এর মধ্যে পূর্ণ সংখ্যা দিন।" };
  await db
    .insert(schema.appMeta)
    .values({ key: KEY, value: String(n) })
    .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: String(n), updatedAt: new Date() } });
  return { ok: true };
}

/**
 * True when a paused conversation should let the bot answer this customer message:
 * our last outgoing message (any: CRM, phone app, Page inbox, template) is at least `hours`
 * older than the customer's message, and no AI handoff is waiting for a person.
 */
export function pauseHasLapsed(
  conversation: { botPaused: boolean; needsHuman: boolean; lastOutboundMessageAt: Date | null },
  messageAt: Date,
  hours: number,
): boolean {
  if (!conversation.botPaused || conversation.needsHuman || hours <= 0) return false;
  if (!conversation.lastOutboundMessageAt) return true;
  return messageAt.getTime() - conversation.lastOutboundMessageAt.getTime() >= hours * HOUR;
}

/**
 * Clears the pause, re-checking the silence in the same statement: if a person replied in the
 * meantime (newer last outbound) or an AI handoff is waiting, nothing changes.
 */
export async function resumeLapsedPause(db: Db, conversationId: string, messageAt: Date, hours: number): Promise<boolean> {
  if (hours <= 0) return false;
  const c = schema.conversations;
  const silentSince = new Date(messageAt.getTime() - hours * HOUR);
  const done = await db
    .update(c)
    .set({ botPaused: false })
    .where(and(eq(c.id, conversationId), eq(c.botPaused, true), eq(c.needsHuman, false), or(isNull(c.lastOutboundMessageAt), lte(c.lastOutboundMessageAt, silentSince))))
    .returning({ id: c.id });
  return done.length > 0;
}
