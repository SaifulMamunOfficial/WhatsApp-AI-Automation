import { and, eq, gt, ne } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// "Wait for a person, then the bot." A customer message that the AI would answer, or that arrives
// in a conversation a person has been handling (bot paused), first waits a few minutes (default 5).
//  - If a person replies in that time (CRM, phone app, Page inbox), the bot stays quiet.
//  - If nobody does, the bot answers (and a person's pause on the conversation is lifted).
// So staff who are online keep the conversation; when they are busy or away the customer still
// gets an answer within minutes. A conversation flagged "needs a human" (AI handoff) stays paused.

export const DEFAULT_HUMAN_WAIT_MINUTES = 5;
export const MAX_HUMAN_WAIT_MINUTES = 120;

const KEY = "bot_human_wait_minutes";
const MINUTE = 60 * 1000;

export function parseWaitMinutes(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_HUMAN_WAIT_MINUTES) return null;
  return n;
}

export async function getHumanWaitMinutes(db: Db): Promise<number> {
  const [row] = await db.select({ value: schema.appMeta.value }).from(schema.appMeta).where(eq(schema.appMeta.key, KEY)).limit(1);
  return parseWaitMinutes(row?.value) ?? DEFAULT_HUMAN_WAIT_MINUTES;
}

export async function setHumanWaitMinutes(db: Db, minutes: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const n = parseWaitMinutes(minutes);
  if (n === null) return { ok: false, error: "মিনিট ০ থেকে ১২০-এর মধ্যে পূর্ণ সংখ্যা দিন।" };
  await db
    .insert(schema.appMeta)
    .values({ key: KEY, value: String(n) })
    .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: String(n), updatedAt: new Date() } });
  return { ok: true };
}

/** When the bot may act on a customer message sent at `sentAt`. */
export function botDueAt(sentAt: Date, minutes: number): Date {
  return new Date(sentAt.getTime() + minutes * MINUTE);
}

/** Did a person (not the bot) send anything in this conversation after the customer's message? Reactions do not count. */
export async function humanRepliedSince(db: Db, conversationId: string, since: Date): Promise<boolean> {
  const m = schema.messages;
  const [row] = await db
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "outbound"), eq(m.sentByBot, false), ne(m.type, "reaction"), gt(m.sentAt, since)))
    .limit(1);
  return !!row;
}

/** Has the customer written again since? Then only that newest message gets the bot's answer. */
export async function newerCustomerMessage(db: Db, conversationId: string, since: Date): Promise<boolean> {
  const m = schema.messages;
  const [row] = await db
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "inbound"), eq(m.source, "api"), ne(m.type, "reaction"), gt(m.sentAt, since)))
    .limit(1);
  return !!row;
}

/** Lifts a person's pause, unless an AI handoff is waiting for a person. */
export async function liftPause(db: Db, conversationId: string): Promise<boolean> {
  const c = schema.conversations;
  const done = await db
    .update(c)
    .set({ botPaused: false })
    .where(and(eq(c.id, conversationId), eq(c.botPaused, true), eq(c.needsHuman, false)))
    .returning({ id: c.id });
  return done.length > 0;
}
