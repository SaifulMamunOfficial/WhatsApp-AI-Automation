import { and, eq, isNull } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";
import { botModeColumns, isBotMode } from "./bot-mode";
import { consentConfig, keywordConfig, officeHoursConfig, welcomeConfig, type KeywordMedia } from "./config";

// Admin-side changes to automation rules and the per-channel bot switch.

export type AdminResult = { ok: true } | { ok: false; error: string };

const DEFAULT_NAMES = { welcome: "স্বাগত মেসেজ", office_hours: "অফিস সময়ের বাইরে" } as const;

/** The welcome message and the after-hours notice: one global row each. */
export async function saveSimpleAutomation(
  db: Db,
  kind: "welcome" | "office_hours",
  text: string,
  enabled: boolean,
): Promise<AdminResult> {
  const parsed = (kind === "welcome" ? welcomeConfig : officeHoursConfig).safeParse({ text });
  if (!parsed.success) return { ok: false, error: "টেক্সট ১ থেকে ১০০০ অক্ষরের মধ্যে হতে হবে।" };
  const clean = parsed.data.text;

  const a = schema.automations;
  const [existing] = await db.select({ id: a.id, config: a.config }).from(a).where(and(eq(a.kind, kind), isNull(a.channelId))).limit(1);
  if (existing) {
    // Keep settings the form does not edit (e.g. the welcome idleHours).
    const merged = { ...(existing.config as object), text: clean };
    await db.update(a).set({ config: merged, enabled, updatedAt: new Date() }).where(eq(a.id, existing.id));
  } else {
    await db.insert(a).values({ kind, name: DEFAULT_NAMES[kind], config: kind === "welcome" ? { text: clean, idleHours: 72 } : { text: clean }, enabled });
  }
  return { ok: true };
}

/** The one-time "do you want broadcasts?" question (WhatsApp): its text, button titles and switch. */
export async function saveConsentAutomation(
  db: Db,
  input: { text: string; yes: string; no: string; enabled: boolean; header?: string; footer?: string; yesReply?: string; noReply?: string; delayMinutes?: number },
): Promise<AdminResult> {
  const { enabled, ...fields } = input;
  const parsed = consentConfig.safeParse(fields);
  if (!parsed.success) return { ok: false, error: "প্রশ্ন ও উত্তর ১–১০০০ অক্ষর, প্রতিটা বোতাম ১–২০ অক্ষর, শিরোনাম ও নিচের লেখা সর্বোচ্চ ৬০ অক্ষর, আর অপেক্ষা ০–৭২০ মিনিট হতে হবে।" };
  const a = schema.automations;
  const [existing] = await db.select({ id: a.id }).from(a).where(and(eq(a.kind, "consent"), isNull(a.channelId))).limit(1);
  if (existing) await db.update(a).set({ config: parsed.data, enabled, updatedAt: new Date() }).where(eq(a.id, existing.id));
  else await db.insert(a).values({ kind: "consent", name: "broadcast consent", config: parsed.data, enabled });
  return { ok: true };
}

/** `keywordsCsv`: comma, Bengali comma or newline separated. */
export async function addKeywordRule(
  db: Db,
  input: { name?: string; keywordsCsv: string; reply: string; match: "contains" | "exact"; media?: KeywordMedia },
): Promise<AdminResult> {
  const parsed = parseKeywordInput(input);
  if (!parsed.success) return { ok: false, error: KEYWORD_ERROR };

  await db.insert(schema.automations).values({
    kind: "keyword",
    name: (input.name?.trim() || parsed.data.keywords[0]).slice(0, 100),
    // New rules go after existing ones; lower priority number is checked first.
    priority: 100 + (await countKeywordRules(db)),
    config: parsed.data,
  });
  return { ok: true };
}

const KEYWORD_ERROR = "কমপক্ষে একটি keyword ও একটি উত্তর দিন (উত্তর সর্বোচ্চ ১০০০ অক্ষর)।";

function parseKeywordInput(input: { keywordsCsv: string; reply: string; match: "contains" | "exact"; media?: KeywordMedia }) {
  const keywords = input.keywordsCsv.split(/[,،\n]/).map((k) => k.trim()).filter(Boolean);
  return keywordConfig.safeParse({ keywords, match: input.match, reply: input.reply, ...(input.media ? { media: input.media } : {}) });
}

/**
 * Edits a keyword rule. `media`: undefined keeps the current picture/video, null removes it.
 * The old file stays on disk: messages already sent with it still show it in the inbox.
 */
export async function updateKeywordRule(
  db: Db,
  id: string,
  input: { keywordsCsv: string; reply: string; match: "contains" | "exact"; media?: KeywordMedia | null },
): Promise<AdminResult> {
  const a = schema.automations;
  const [row] = await db.select({ config: a.config }).from(a).where(and(eq(a.id, id), eq(a.kind, "keyword"))).limit(1);
  if (!row) return { ok: false, error: "নিয়ম পাওয়া যায়নি।" };
  const current = keywordConfig.safeParse(row.config);
  const media = input.media === undefined ? (current.success ? current.data.media : undefined) : (input.media ?? undefined);
  const parsed = parseKeywordInput({ ...input, media });
  if (!parsed.success) return { ok: false, error: KEYWORD_ERROR };
  await db.update(a).set({ config: parsed.data, updatedAt: new Date() }).where(eq(a.id, id));
  return { ok: true };
}

async function countKeywordRules(db: Db): Promise<number> {
  const rows = await db.select({ id: schema.automations.id }).from(schema.automations).where(eq(schema.automations.kind, "keyword"));
  return rows.length;
}

export async function deleteAutomation(db: Db, id: string): Promise<AdminResult> {
  const gone = await db.delete(schema.automations).where(eq(schema.automations.id, id)).returning({ id: schema.automations.id });
  return gone.length ? { ok: true } : { ok: false, error: "নিয়ম পাওয়া যায়নি।" };
}

export async function setAutomationEnabled(db: Db, id: string, enabled: boolean): Promise<AdminResult> {
  const a = schema.automations;
  const done = await db.update(a).set({ enabled, updatedAt: new Date() }).where(eq(a.id, id)).returning({ id: a.id });
  return done.length ? { ok: true } : { ok: false, error: "নিয়ম পাওয়া যায়নি।" };
}

/**
 * Per-channel master switch. Go-live rule: new real channels start OFF; turn on first
 * out-of-hours only, then fully (docs/META_NOTES.md).
 */
/** Off / only when the office is closed / always. */
export async function setBotMode(db: Db, channelId: string, mode: string): Promise<AdminResult> {
  if (!isBotMode(mode)) return { ok: false, error: "bot-এর মোড ঠিক নয়।" };
  const c = schema.channels;
  const done = await db.update(c).set(botModeColumns(mode)).where(eq(c.id, channelId)).returning({ id: c.id });
  return done.length ? { ok: true } : { ok: false, error: "চ্যানেল পাওয়া যায়নি।" };
}

export async function setBotEnabled(db: Db, channelId: string, enabled: boolean): Promise<AdminResult> {
  const c = schema.channels;
  const done = await db.update(c).set({ botEnabled: enabled, botAfterHoursOnly: false }).where(eq(c.id, channelId)).returning({ id: c.id });
  return done.length ? { ok: true } : { ok: false, error: "চ্যানেল পাওয়া যায়নি।" };
}
