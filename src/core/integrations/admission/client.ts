import { inArray } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

// Client for the admission site's read-only CRM API (academy.saimum.org):
//   POST {base}/api/crm/status  { id, mobile }  ->  { found:false } | applicant | student
// Settings live in app_meta; the key is stored encrypted and never returned to the browser.

const ENABLED = "admission_enabled";
const BASE_URL = "admission_base_url";
const KEY = "admission_key_enc";
const TIMEOUT_MS = 5000;

export type StageState = "pending" | "completed" | "rejected";
/**
 * What the site says about one person. `kind` is the site's own word (applicant, student, and later
 * e.g. workshop kinds); `style` says which fields came with it: a stage + payment (someone going
 * through admission) or tuition dues (someone already enrolled). New kinds work as long as they
 * come in one of these two shapes.
 */
export type AdmissionStatus =
  | { found: false }
  | {
      found: true;
      style: "payment";
      kind: string;
      departments: string[];
      stage: string;
      stageLabel: string;
      stageState: StageState;
      payment: { status: "paid" | "due"; amountDue: number; feeLabel: string | null };
      nextStep: string | null;
      /** Name of the student, only when the site sends it (after the ID and mobile matched). */
      name?: string;
    }
  | { found: true; style: "dues"; kind: string; departments: string[]; dues: { months: number; amount: number; lateFee: number; monthsLabel: string | null }; name?: string };

export interface AdmissionSettings {
  enabled: boolean;
  baseUrl: string;
  hasKey: boolean;
  keyHint: string | null;
}

export type Result = { ok: true } | { ok: false; error: string };

async function readMeta(db: Db): Promise<Map<string, string>> {
  const rows = await db.select({ key: schema.appMeta.key, value: schema.appMeta.value }).from(schema.appMeta).where(inArray(schema.appMeta.key, [ENABLED, BASE_URL, KEY]));
  return new Map(rows.map((r) => [r.key, r.value]));
}

async function put(db: Db, key: string, value: string) {
  await db.insert(schema.appMeta).values({ key, value }).onConflictDoUpdate({ target: schema.appMeta.key, set: { value, updatedAt: new Date() } });
}

/** Origin only (https, or http on localhost for development); anything else is rejected. */
export function normalizeBaseUrl(input: string): string | null {
  try {
    const u = new URL(input.trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export async function getAdmissionSettings(db: Db): Promise<AdmissionSettings> {
  const m = await readMeta(db);
  let keyHint: string | null = null;
  const enc = m.get(KEY);
  if (enc) {
    try {
      keyHint = decryptSecret(enc).slice(-4);
    } catch {
      keyHint = null;
    }
  }
  return { enabled: m.get(ENABLED) === "true", baseUrl: m.get(BASE_URL) ?? "", hasKey: !!enc, keyHint };
}

/** A blank key keeps the saved one. */
export async function saveAdmissionSettings(db: Db, input: { enabled: boolean; baseUrl: string; apiKey?: string }): Promise<Result> {
  const base = normalizeBaseUrl(input.baseUrl);
  if (!base) return { ok: false, error: "সাইটের ঠিকানা ঠিক নয় (https:// দিয়ে শুরু)।" };
  const key = (input.apiKey ?? "").trim();
  if (key && (key.length < 32 || key.length > 500 || /\s/.test(key))) return { ok: false, error: "API key ঠিক নয় (ফাঁকা ছাড়া অন্তত ৩২ অক্ষর)।" };
  if (key) {
    try {
      await put(db, KEY, encryptSecret(key));
    } catch {
      return { ok: false, error: "সার্ভারে ENCRYPTION_KEY সেট করা নেই, তাই key সেভ করা যায়নি।" };
    }
  }
  const s = await getAdmissionSettings(db);
  if (input.enabled && !(key || s.hasKey)) return { ok: false, error: "আগে API key দিন, তারপর চালু করুন।" };
  await put(db, BASE_URL, base);
  await put(db, ENABLED, input.enabled ? "true" : "false");
  return { ok: true };
}

export interface ActiveAdmission {
  baseUrl: string;
  key: string;
}

/** Settings ready to call the site, or null when switched off / incomplete. */
export async function getActiveAdmission(db: Db): Promise<ActiveAdmission | null> {
  const m = await readMeta(db);
  if (m.get(ENABLED) !== "true" || !m.get(BASE_URL) || !m.get(KEY)) return null;
  try {
    return { baseUrl: m.get(BASE_URL)!, key: decryptSecret(m.get(KEY)!) };
  } catch {
    return null;
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 10) : []);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);

/** Checks the shape of the site's answer; anything unexpected is an error, never a guess. */
export function parseStatus(raw: unknown): AdmissionStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.found === false) return { found: false };
  if (o.found !== true) return null;
  const kind = str(o.kind);
  if (!kind || !/^[a-z_]{3,40}$/.test(kind)) return null;
  // One line of plain text: the name goes into a chat message.
  const person = str(o.name)?.replace(/[\s*_~\x60]+/g, " ").trim().slice(0, 80);
  const named = person ? { name: person } : {};
  if (o.payment && typeof o.payment === "object") {
    const p = o.payment as Record<string, unknown>;
    const state = o.stage_state;
    if ((p.status !== "paid" && p.status !== "due") || (state !== "pending" && state !== "completed" && state !== "rejected")) return null;
    const stageLabel = str(o.stage_label);
    if (!stageLabel) return null;
    return { found: true, style: "payment", kind, departments: strList(o.departments), stage: str(o.stage) ?? "", stageLabel, stageState: state, payment: { status: p.status, amountDue: num(p.amount_due), feeLabel: str(p.fee_label) }, nextStep: str(o.next_step), ...named };
  }
  if (o.dues && typeof o.dues === "object") {
    const d = o.dues as Record<string, unknown>;
    return { found: true, style: "dues", kind, departments: strList(o.departments), dues: { months: num(d.months), amount: num(d.amount), lateFee: num(d.late_fee), monthsLabel: str(d.months_label) }, ...named };
  }
  return null;
}

/** Asks the site. Throws on network error, timeout, non-200 or a malformed answer (callers hand over to a person). */
export async function fetchAdmissionStatus(cfg: ActiveAdmission, id: string, mobile: string, fetchImpl: typeof fetch = fetch): Promise<AdmissionStatus> {
  const res = await fetchImpl(`${cfg.baseUrl}/api/crm/status`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ id, mobile }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`admission_http_${res.status}`);
  const parsed = parseStatus(await res.json());
  if (!parsed) throw new Error("admission_bad_response");
  return parsed;
}

export type FindRegistrationResult = { found: false } | { found: true; multiple: true } | { found: true; multiple?: false; registrationNo: string; /** The usual status object the site sends in the same answer, if it is well-formed. */ status: AdmissionStatus | null };

export function parseFindRegistration(raw: unknown): FindRegistrationResult | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.found === false) return { found: false };
  if (o.found !== true) return null;
  if (o.multiple === true) return { found: true, multiple: true };
  const no = typeof o.registration_no === "string" ? o.registration_no.trim().toUpperCase() : "";
  return /^SRI-\d{1,8}$/.test(no) ? { found: true, registrationNo: no, status: parseStatus(raw) } : null;
}

/** "Forgot my registration number": the same /status call, with mobile + birth date instead of the ID. Mobile + birth date (YYYY-MM-DD), plus the student's name when several match. Throws like fetchAdmissionStatus. */
export async function findRegistration(cfg: ActiveAdmission, input: { mobile: string; birthDate: string; name?: string }, fetchImpl: typeof fetch = fetch): Promise<FindRegistrationResult> {
  const res = await fetchImpl(`${cfg.baseUrl}/api/crm/status`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ mobile: input.mobile, birth_date: input.birthDate, ...(input.name ? { name: input.name } : {}) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`admission_http_${res.status}`);
  const parsed = parseFindRegistration(await res.json());
  if (!parsed) throw new Error("admission_bad_response");
  return parsed;
}

/** Settings page "test": a harmless request that must come back as found:false (401/503 = key or site problem). */
export async function testAdmission(db: Db, fetchImpl: typeof fetch = fetch): Promise<Result> {
  const cfg = await getActiveAdmission(db);
  if (!cfg) return { ok: false, error: "আগে সেভ করে সংযোগ চালু করুন।" };
  try {
    await fetchAdmissionStatus(cfg, "SRI-0", "01000000000", fetchImpl);
    return { ok: true };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (m.endsWith("401")) return { ok: false, error: "সাইট key গ্রহণ করেনি (401)। key মিলিয়ে দেখুন।" };
    if (m.endsWith("503")) return { ok: false, error: "সাইটে CRM_API_KEY সেট করা নেই (503)।" };
    // the real reason (DNS, timeout, TLS, an HTTP status...) goes to the server log only: never the key, id or number
    const cause = e instanceof Error ? (e.cause as { code?: string; message?: string } | undefined) : undefined;
    console.error("[admission] test failed:", e instanceof Error ? `${e.name}: ${e.message}` : "unknown", cause?.code ?? cause?.message ?? "");
    if (m.endsWith("403")) return { ok: false, error: "সাইট অনুরোধ আটকে দিয়েছে (403)। সাইটের IP সীমা বা Cloudflare-এর নিয়ম দেখুন।" };
    if (m.endsWith("429")) return { ok: false, error: "সাইট অনুরোধ সীমা পেরিয়েছে (429), কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
    if (m.startsWith("admission_http_")) return { ok: false, error: "সাইট অপ্রত্যাশিত কোড দিয়েছে (৪০০ বা ৫০০ ধরনের)।" };
    if (m === "admission_bad_response") return { ok: false, error: "সাইটের উত্তরের আকার প্রত্যাশিত নয়।" };
    return { ok: false, error: "সাইটে পৌঁছানো যায়নি (সময় শেষ বা নেটওয়ার্ক সমস্যা)।" };
  }
}
