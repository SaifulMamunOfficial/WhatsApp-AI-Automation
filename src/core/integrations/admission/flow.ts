import { and, desc, eq, ne } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";
import { sendReply, type SendDeps, type SendReplyResult } from "@/core/inbox/send";
import { publishInboxEvent } from "@/core/inbox/events";
import { fetchAdmissionStatus, getActiveAdmission, type ActiveAdmission, type AdmissionStatus } from "./client";

// WhatsApp/Messenger support flow for admission-site lookups. Deterministic: the AI never sees
// or writes these numbers. A customer proves who they are with a registration number / student ID
// AND the mobile number on the record; only then does the bot say anything personal.

export const ASK_MOBILE = "ধন্যবাদ। এবার আবেদন বা ভর্তির সময় যে মোবাইল নম্বর দিয়েছিলেন, সেটা লিখুন।";
export const NOT_MATCHED = "তথ্য মেলেনি। রেজিস্ট্রেশন নম্বর/আইডি আর মোবাইল নম্বর আবার দেখে লিখুন।";
export const UNAVAILABLE = "এই মুহূর্তে তথ্য আনতে পারছি না। আমাদের একজন প্রতিনিধি দেখে জানাবেন।";
export const TOO_MANY = "তথ্য মিলছে না। আমাদের একজন প্রতিনিধি আপনার সাথে যোগাযোগ করবেন।";
const MAX_MISSES = 3;
const HISTORY = 8;

const BN = "০১২৩৪৫৬৭৮৯";
export const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));

export interface Credentials {
  id: string | null;
  mobile: string | null;
}

/** Registration number (SRI-123) or 12-digit student ID, and a Bangladeshi mobile number, from free text. */
export function extractCredentials(text: string): Credentials {
  const t = toAscii(text);
  let id: string | null = null;
  const sri = t.match(/\bSRI[\s-]?(\d{1,8})\b/i);
  if (sri) id = `SRI-${sri[1]}`;
  const compact = t.replace(/(?<=\d)[\s-](?=\d)/g, "");
  const sid = compact.match(/(?<![\d+])\d{12}(?!\d)/);
  if (!id && sid) id = sid[0];
  const rest = id ? compact.replace(id.replace("SRI-", ""), " ") : compact;
  const mob = rest.match(/(?<![\d])(?:\+?88)?(01\d{9})(?!\d)/);
  return { id, mobile: mob ? mob[1] : null };
}

export function siteLinks(baseUrl: string) {
  return { status: `${baseUrl}/status-check`, portal: `${baseUrl}/student-profile` };
}

const taka = (n: number) => `${toBn(n)} টাকা`;
const toBn = (n: number) => String(n).replace(/\d/g, (d) => BN[Number(d)]);

/** The customer-facing answer for a verified lookup (short, fixed wording). */
export function composeReply(s: Extract<AdmissionStatus, { found: true }>, baseUrl: string): string {
  const links = siteLinks(baseUrl);
  if (s.kind === "applicant") {
    const lines: string[] = [];
    if (s.departments.length) lines.push(`আপনি যে বিষয়ে আগ্রহী: ${s.departments.join(", ")}`);
    if (s.stageState === "rejected") lines.push(`আপনার আবেদন এখন "${s.stageLabel}" ধাপে; এই ধাপে অগ্রসর হননি।`);
    else if (s.stageState === "completed") lines.push(`আপনার "${s.stageLabel}" ধাপ সম্পন্ন হয়েছে।`);
    else lines.push(`আপনার আবেদন এখন "${s.stageLabel}" ধাপে আছে।`);
    if (s.payment.status === "due") {
      lines.push(`${s.payment.feeLabel ?? "ফি"} বাকি: ${taka(s.payment.amountDue)}।`);
      lines.push(`পেমেন্ট করতে: ${links.status} পেজে রেজিস্ট্রেশন নম্বর ও মোবাইল দিয়ে খুঁজুন, তারপর "পেমেন্ট করুন" চাপুন।`);
    } else {
      lines.push("আপনার পেমেন্ট সম্পূর্ণ আছে।");
      if (s.nextStep) lines.push(`পরের ধাপ: ${s.nextStep}।`);
    }
    return lines.join("\n");
  }
  const lines: string[] = [];
  if (s.departments.length) lines.push(`বিভাগ: ${s.departments.join(", ")}`);
  if (s.dues.months === 0) lines.push("আপনার কোনো ফি বাকি নেই।");
  else {
    lines.push(`${toBn(s.dues.months)} মাসের ফি বাকি${s.dues.monthsLabel ? ` (${s.dues.monthsLabel})` : ""}: মোট ${taka(s.dues.amount)}${s.dues.lateFee > 0 ? `, এর মধ্যে দেরি-ফি ${taka(s.dues.lateFee)}` : ""}।`);
    lines.push(`ফি দিতে স্টুডেন্ট পোর্টালে লগইন করুন: ${links.portal}`);
  }
  return lines.join("\n");
}

async function recentInboundTexts(db: Db, conversationId: string): Promise<string[]> {
  const m = schema.messages;
  const rows = await db
    .select({ body: m.body })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "inbound"), eq(m.type, "text"), ne(m.status, "failed")))
    .orderBy(desc(m.sentAt))
    .limit(HISTORY);
  return rows.map((r) => r.body ?? "").filter(Boolean);
}

async function lastBotText(db: Db, conversationId: string): Promise<string | null> {
  const m = schema.messages;
  const [r] = await db.select({ body: m.body }).from(m).where(and(eq(m.conversationId, conversationId), eq(m.direction, "outbound"), eq(m.sentByBot, true))).orderBy(desc(m.sentAt)).limit(1);
  return r?.body ?? null;
}

async function missCount(db: Db, conversationId: string): Promise<number> {
  const m = schema.messages;
  const rows = await db.select({ id: m.id }).from(m).where(and(eq(m.conversationId, conversationId), eq(m.sentByBot, true), eq(m.body, NOT_MATCHED)));
  return rows.length;
}

export type AdmissionOutcome =
  | { handled: false }
  | { handled: true; kind: "ask_mobile" | "found" | "not_matched" | "unavailable" | "too_many"; sent: SendReplyResult };

export interface AdmissionDeps {
  send: SendDeps;
  /** Marks the conversation as needing a person (the bot keeps running). */
  markNeedsHuman: (conversationId: string) => Promise<void>;
  fetchImpl?: typeof fetch;
  config?: ActiveAdmission | null;
}

/**
 * Handles one customer text if it carries (or continues) an admission lookup. Returns
 * { handled:false } to let the normal bot (keywords, AI, notices) answer instead.
 */
export async function runAdmissionFlow(db: Db, deps: AdmissionDeps, input: { conversationId: string; contactId: string; text: string }): Promise<AdmissionOutcome> {
  const cfg = deps.config !== undefined ? deps.config : await getActiveAdmission(db);
  if (!cfg) return { handled: false };

  const now = extractCredentials(input.text);
  if (!now.id && !now.mobile) return { handled: false };
  const say = (text: string) => sendReply(db, deps.send, { conversationId: input.conversationId, text, sender: "bot" });

  // Pull whichever half is missing from the last few messages (the customer often sends them one by one).
  let { id, mobile } = now;
  if (!id || !mobile) {
    for (const t of await recentInboundTexts(db, input.conversationId)) {
      const c = extractCredentials(t);
      id ??= c.id;
      mobile ??= c.mobile;
    }
  }
  // A number alone only counts as the answer to our question, not as a stray number in a normal chat.
  if (!now.id && now.mobile) {
    const last = await lastBotText(db, input.conversationId);
    if (last !== ASK_MOBILE && last !== NOT_MATCHED) return { handled: false };
  }
  if (!id) return { handled: false };
  if (!mobile) return { handled: true, kind: "ask_mobile", sent: await say(ASK_MOBILE) };

  let status: AdmissionStatus;
  try {
    status = await fetchAdmissionStatus(cfg, id, mobile, deps.fetchImpl);
  } catch {
    await deps.markNeedsHuman(input.conversationId);
    return { handled: true, kind: "unavailable", sent: await say(UNAVAILABLE) };
  }
  if (!status.found) {
    if ((await missCount(db, input.conversationId)) + 1 >= MAX_MISSES) {
      await deps.markNeedsHuman(input.conversationId);
      return { handled: true, kind: "too_many", sent: await say(TOO_MANY) };
    }
    return { handled: true, kind: "not_matched", sent: await say(NOT_MATCHED) };
  }
  await db
    .update(schema.contacts)
    .set({ admissionKind: status.kind, admissionSnapshot: snapshotOf(status), admissionCheckedAt: new Date() })
    .where(eq(schema.contacts.id, input.contactId));
  publishInboxEvent({ type: "conversation", conversationId: input.conversationId });
  return { handled: true, kind: "found", sent: await say(composeReply(status, cfg.baseUrl)) };
}

/** What staff see: no ID or mobile, just the state. */
function snapshotOf(s: Extract<AdmissionStatus, { found: true }>): Record<string, unknown> {
  return s.kind === "applicant"
    ? { departments: s.departments, stageLabel: s.stageLabel, stageState: s.stageState, paymentStatus: s.payment.status, amountDue: s.payment.amountDue, feeLabel: s.payment.feeLabel }
    : { departments: s.departments, months: s.dues.months, amount: s.dues.amount, lateFee: s.dues.lateFee, monthsLabel: s.dues.monthsLabel };
}
