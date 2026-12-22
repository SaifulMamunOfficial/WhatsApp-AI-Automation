import { and, desc, eq, ne } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";
import { sendReply, type SendDeps, type SendReplyResult } from "@/core/inbox/send";
import { publishInboxEvent } from "@/core/inbox/events";
import { toAscii } from "./flow-text";
import { parseBirthDate, withoutDates } from "./birthdate";
import { FORGOT_ASK_DOB, FORGOT_ASK_MOBILE, FORGOT_ASK_NAME, FORGOT_BAD_DOB, FORGOT_NOT_MATCHED, FORGOT_STATES, FORGOT_STUDENT, forgotIntent } from "./forgot";
import { fetchAdmissionStatus, findRegistration, getActiveAdmission, type ActiveAdmission, type AdmissionStatus } from "./client";

// WhatsApp/Messenger support flow for admission-site lookups. Deterministic: the AI never sees
// or writes these numbers. A customer proves who they are with a registration number / student ID
// AND the mobile number on the record; only then does the bot say anything personal.

export const ASK_ID = "আপনার নিজের রেজিস্ট্রেশন নম্বরটা লিখুন (SRI- দিয়ে শুরু)। নিয়মিত শিক্ষার্থী হলে ১২ ডিজিটের স্টুডেন্ট আইডি লিখুন, আমি দেখে জানাচ্ছি।";
export const ASK_ID_IMAGE = "ছবিটি পেয়েছি। পেমেন্ট বা আবেদনের অবস্থা দেখতে আপনার নিজের রেজিস্ট্রেশন নম্বরটা লিখুন (SRI- দিয়ে শুরু)। নিয়মিত শিক্ষার্থী হলে ১২ ডিজিটের স্টুডেন্ট আইডি লিখুন।";
export const ASK_MOBILE = "ধন্যবাদ। এবার আবেদন বা ভর্তির সময় যে মোবাইল নম্বর দিয়েছিলেন, সেটা লিখুন।";
export const NOT_MATCHED = "তথ্য মেলেনি। রেজিস্ট্রেশন নম্বর/আইডি আর মোবাইল নম্বর আবার দেখে লিখুন।";
export const UNAVAILABLE = "এই মুহূর্তে তথ্য আনতে পারছি না। আমাদের একজন প্রতিনিধি দেখে জানাবেন।";
export const TOO_MANY = "তথ্য মিলছে না। আমাদের একজন প্রতিনিধি আপনার সাথে যোগাযোগ করবেন।";
const MAX_MISSES = 3;
const PAYMENT_SMS = /trx\s*id|txn|transaction|ট্রানজেকশন|ট্রান্সজেকশন|পেমেন্ট\s*(সফল|সম্পন্ন)|payment\s*(successful|received)/i;
const HISTORY = 8;

const BN = "০১২৩৪৫৬৭৮৯";
export { toAscii };

export interface Credentials {
  id: string | null;
  mobile: string | null;
  /** The customer gave only the number part (e.g. "2241"); we completed it to SRI-2241 and tell them so. */
  completed?: boolean;
}

/** Registration number (SRI-123) or 12-digit student ID, and a Bangladeshi mobile number, from free text. */
export function extractCredentials(text: string, opts: { bareNumber?: boolean } = {}): Credentials {
  const t = toAscii(text);
  let id: string | null = null;
  const sri = t.match(/\bSRI[\s:.#-]*(\d{1,8})\b/i);
  if (sri) id = `SRI-${sri[1]}`;
  // "রেজিস্ট্রেশন নাম্বার 2241" / "registration no: 2241" (a short number straight after the words)
  const reg = !id && t.match(/(?:রেজিস্ট্রেশন|রেজিষ্ট্রেশন|রেজিঃ|registration|reg\.?)\s*(?:নম্বর|নাম্বার|নং|no\.?|number)?\s*[:#.-]?\s*(\d{3,6})(?!\d)/i);
  if (reg) id = `SRI-${reg[1]}`;
  // Right after we asked for the registration number, a lone 3-6 digit number is that number.
  let completed = false;
  const bare = opts.bareNumber && !id && t.trim().match(/^\D{0,3}(\d{3,6})\D{0,3}$/);
  if (bare) {
    id = `SRI-${bare[1]}`;
    completed = true;
  }
  const compact = t.replace(/(?<=\d)[\s-](?=\d)/g, "");
  const sid = compact.match(/(?<![\d+])\d{12}(?!\d)/);
  if (!id && sid) id = sid[0];
  const rest = id ? compact.replace(id.replace("SRI-", ""), " ") : compact;
  const mob = rest.match(/(?<![\d])(?:\+?88)?(01\d{9})(?!\d)/);
  return { id, mobile: mob ? mob[1] : null, ...(completed || reg ? { completed: true } : {}) };
}

export function siteLinks(baseUrl: string) {
  return { status: `${baseUrl}/status-check`, portal: `${baseUrl}/student-profile` };
}

const taka = (n: number) => `${toBn(n)} টাকা`;
const toBn = (n: number) => String(n).replace(/\d/g, (d) => BN[Number(d)]);

/** The customer-facing answer for a verified lookup (short, fixed wording). */
export function composeReply(s: Extract<AdmissionStatus, { found: true }>, baseUrl: string): string {
  const links = siteLinks(baseUrl);
  const greeting = s.name ? [`প্রিয় ${s.name},`] : [];
  // Short facts as bullets, then one blank line, then what to do. Icons only where they carry meaning.
  const facts: string[] = [];
  const after: string[] = [];
  if (s.style === "payment") {
    if (s.departments.length) facts.push(`• আপনি যে বিষয়ে আগ্রহী: ${s.departments.join(", ")}`);
    // Not selected: say so plainly, and never ask for a payment or point at a next step.
    if (s.stageState === "rejected") {
      const round = s.stage === "primary_selection" ? "প্রাথমিক বাছাইয়ে" : `"${s.stageLabel}" ধাপে`;
      return [...greeting, `দুঃখিত, এবার ${round} আপনি নির্বাচিত হননি। ইনশাআল্লাহ আগামী সেশনে আবার চেষ্টা করবেন।`, facts.join("\n")].filter(Boolean).join("\n\n");
    }
    const state = s.stageState === "completed" ? " (সম্পন্ন)" : "";
    facts.push(`• ধাপ: ${s.stageLabel}${state}`);
    if (s.payment.status === "due") {
      facts.push(`• ${s.payment.feeLabel ?? "ফি"} বাকি: ${taka(s.payment.amountDue)}`);
      after.push(`👉 পেমেন্ট করতে:
১. ${links.status} পেজ খুলুন
২. রেজিস্ট্রেশন নম্বর ও মোবাইল নম্বর দিয়ে খুঁজুন
৩. "পেমেন্ট করুন" চাপুন`);
    } else {
      facts.push("• পেমেন্ট: সম্পূর্ণ ✅");
      if (s.nextStep) after.push(`➡️ পরের ধাপ: ${s.nextStep}।`);
    }
  } else {
    if (s.departments.length) facts.push(`• বিভাগ: ${s.departments.join(", ")}`);
    if (s.dues.months === 0) facts.push("• কোনো ফি বাকি নেই ✅");
    else {
      facts.push(`• ${toBn(s.dues.months)} মাসের ফি বাকি${s.dues.monthsLabel ? ` (${s.dues.monthsLabel})` : ""}: মোট ${taka(s.dues.amount)}${s.dues.lateFee > 0 ? `, এর মধ্যে দেরি-ফি ${taka(s.dues.lateFee)}` : ""}`);
      after.push(`👉 ফি দিতে স্টুডেন্ট পোর্টালে লগইন করুন: ${links.portal}`);
    }
  }
  // The site moves an applicant to "workshop" only when the primary selection picked them.
  const selected = s.style === "payment" && s.stage === "workshop" ? ["আলহামদুলিল্লাহ, প্রাথমিক বাছাইয়ে আপনি নির্বাচিত হয়েছেন।"] : [];
  return [...greeting, ...selected, facts.join("\n"), ...after].join("\n\n");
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

async function missCount(db: Db, conversationId: string, notice: string = NOT_MATCHED): Promise<number> {
  const m = schema.messages;
  const rows = await db.select({ id: m.id }).from(m).where(and(eq(m.conversationId, conversationId), eq(m.sentByBot, true), eq(m.body, notice)));
  return rows.length;
}

export type AdmissionOutcome =
  | { handled: false }
  | { handled: true; kind: "ask_id" | "ask_mobile" | "found" | "not_matched" | "unavailable" | "too_many" | "forgot"; sent: SendReplyResult };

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
export async function runAdmissionFlow(
  db: Db,
  deps: AdmissionDeps,
  input: { conversationId: string; contactId: string; text: string | null; type?: "text" | "image"; /** The WhatsApp number the customer writes from (verified by WhatsApp); null for Messenger or hidden numbers. */ senderMobile?: string | null },
): Promise<AdmissionOutcome> {
  const cfg = deps.config !== undefined ? deps.config : await getActiveAdmission(db);
  if (!cfg) return { handled: false };
  const say = (text: string) => sendReply(db, deps.send, { conversationId: input.conversationId, text, sender: "bot" });
  const last = await lastBotText(db, input.conversationId);

  const finish = async (id: string, mobile: string | null, prefix: string, known?: AdmissionStatus | null): Promise<AdmissionOutcome> => {
    let status: AdmissionStatus | null = null;
    const lookup = async (m: string) => {
      try {
        return await fetchAdmissionStatus(cfg, id, m, deps.fetchImpl);
      } catch {
        return "error" as const;
      }
    };
    // No mobile typed: most people applied with the number they are writing from, so try that first
    // (WhatsApp has verified it). The site still needs the ID and number to match; a miss here just
    // means we ask for the mobile, and it does not count as a wrong attempt.
    if (known) {
      status = known;
    } else if (!mobile) {
      if (input.senderMobile) {
        const r = await lookup(input.senderMobile);
        if (r === "error") {
          await deps.markNeedsHuman(input.conversationId);
          return { handled: true, kind: "unavailable", sent: await say(prefix + UNAVAILABLE) };
        }
        if (r.found) status = r;
      }
      if (!status) return { handled: true, kind: "ask_mobile", sent: await say(`${prefix}${ASK_MOBILE}`) };
    } else {
      const r = await lookup(mobile);
      if (r === "error") {
        await deps.markNeedsHuman(input.conversationId);
        return { handled: true, kind: "unavailable", sent: await say(prefix + UNAVAILABLE) };
      }
      status = r;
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
    return { handled: true, kind: "found", sent: await say(prefix + composeReply(status, cfg.baseUrl)) };
  };

  const forgot = async (intent: "registration" | "student" | null): Promise<AdmissionOutcome | null> => {
    const text = input.text ?? "";
    const reply = async (kind: "forgot" | "unavailable" | "too_many", body: string): Promise<AdmissionOutcome> => ({ handled: true, kind, sent: await say(body) });
    if (intent === "student") {
      if (last === FORGOT_STUDENT) return null;
      await deps.markNeedsHuman(input.conversationId);
      return reply("forgot", FORGOT_STUDENT);
    }
    const askingName = last === FORGOT_ASK_NAME;
    const dobAnswer = last === FORGOT_ASK_DOB || last === FORGOT_BAD_DOB;
    const curMobile = extractCredentials(withoutDates(text)).mobile;
    const curDob = parseBirthDate(text, { bare8: dobAnswer });
    const name = askingName && !/\d/.test(text) ? text.trim().replace(/\s+/g, " ").slice(0, 80) : "";
    if (!intent && !curMobile && !curDob && !name) return last === FORGOT_ASK_DOB ? reply("forgot", FORGOT_BAD_DOB) : null;

    let mobile = curMobile;
    let dob = curDob;
    for (const t of [text, ...(await recentInboundTexts(db, input.conversationId))]) {
      mobile ??= extractCredentials(withoutDates(t)).mobile;
      dob ??= parseBirthDate(t, { bare8: t === text && dobAnswer });
      if (mobile && dob) break;
    }
    const useMobile = mobile ?? input.senderMobile ?? null;
    if (!dob) return reply("forgot", useMobile ? FORGOT_ASK_DOB : FORGOT_ASK_MOBILE);
    if (!useMobile) return reply("forgot", FORGOT_ASK_MOBILE);

    let found;
    try {
      found = await findRegistration(cfg, { mobile: useMobile, birthDate: dob, ...(name ? { name } : {}) }, deps.fetchImpl);
    } catch {
      await deps.markNeedsHuman(input.conversationId);
      return reply("unavailable", UNAVAILABLE);
    }
    if (found.found && !found.multiple) {
      return finish(found.registrationNo, useMobile, `আপনার রেজিস্ট্রেশন নম্বর ${found.registrationNo}।

`, found.status);
    }
    if (found.found && !name) return reply("forgot", FORGOT_ASK_NAME);
    // Nothing for the number we are writing from: they probably applied with another one.
    if (!mobile && !found.found) return reply("forgot", FORGOT_ASK_MOBILE);
    if ((await missCount(db, input.conversationId, FORGOT_NOT_MATCHED)) + 1 >= MAX_MISSES) {
      await deps.markNeedsHuman(input.conversationId);
      return reply("too_many", TOO_MANY);
    }
    return reply("forgot", FORGOT_NOT_MATCHED);
  };

  // A picture (usually a payment screenshot): the model cannot read it, but the site can answer
  // once we have the registration number. Asked once, then left alone.
  if (input.type === "image") {
    if (last === ASK_ID_IMAGE || last === ASK_ID) return { handled: false };
    return { handled: true, kind: "ask_id", sent: await say(ASK_ID_IMAGE) };
  }
  const text = input.text ?? "";

  // "I forgot my registration number": find it from mobile + birth date.
  const hasId = !!extractCredentials(text).id;
  const intent = hasId ? null : forgotIntent(text);
  if (!hasId && (intent || (!!last && FORGOT_STATES.includes(last)))) {
    const r = await forgot(intent);
    if (r) return r;
  }

  // Right after we asked for the number, a bare "2241" is that number.
  const askedForId = !!last && (last === ASK_ID || last === ASK_ID_IMAGE || last.includes("রেজিস্ট্রেশন নম্বর"));
  const now = extractCredentials(text, { bareNumber: askedForId });
  if (!now.id && !now.mobile) {
    // A pasted payment SMS ("TrxID ...") with no number in it: ask for the number, once.
    if (PAYMENT_SMS.test(text) && last !== ASK_ID && last !== ASK_ID_IMAGE) return { handled: true, kind: "ask_id", sent: await say(ASK_ID) };
    return { handled: false };
  }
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
    if (!last || (!last.endsWith(ASK_MOBILE) && last !== NOT_MATCHED)) return { handled: false };
  }
  if (!id) return { handled: false };
  // They gave only "2241": say what the full number is, so they know it for next time.
  return finish(id, mobile, now.completed ? `আপনার সম্পূর্ণ রেজিস্ট্রেশন নম্বর ${id}।

` : "");
}

/** What staff see: no ID or mobile, just the state. */
function snapshotOf(s: Extract<AdmissionStatus, { found: true }>): Record<string, unknown> {
  return s.style === "payment"
    ? { style: s.style, departments: s.departments, stageLabel: s.stageLabel, stageState: s.stageState, paymentStatus: s.payment.status, amountDue: s.payment.amountDue, feeLabel: s.payment.feeLabel }
    : { style: s.style, departments: s.departments, months: s.dues.months, amount: s.dues.amount, lateFee: s.dues.lateFee, monthsLabel: s.dues.monthsLabel };
}
