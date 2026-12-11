import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { ingestEvents } from "@/core/inbox/ingest";
import { processNewInbound, type RunDeps } from "@/core/automation/run";
import { getActiveAdmission, getAdmissionSettings, normalizeBaseUrl, parseStatus, saveAdmissionSettings, testAdmission } from "@/core/integrations/admission/client";
import { ASK_ID, ASK_ID_IMAGE, ASK_MOBILE, NOT_MATCHED, composeReply, extractCredentials } from "@/core/integrations/admission/flow";
import type { NormalizedMessage } from "@/channels/types";
import { createTestDb } from "./helpers/test-db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const NOW = new Date("2026-03-10T08:00:00Z");
const KEY = "k".repeat(40);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = "9".repeat(64);
  t = await createTestDb();
}, 60_000);
afterAll(async () => t.close());
afterEach(() => vi.unstubAllGlobals());

const APPLICANT = { found: true, kind: "applicant", departments: ["গান"], stage: "application_submitted", stage_label: "আবেদন জমা", stage_state: "pending", payment: { status: "due", amount_due: 100, fee_label: "নিবন্ধন ফি" }, next_step: "ফি দিন" };
const STUDENT = { found: true, kind: "student", departments: ["সঙ্গীত"], dues: { months: 2, amount: 2050, late_fee: 50, months_label: "অক্টোবর, নভেম্বর" } };

describe("extractCredentials", () => {
  it("reads registration numbers, student IDs and mobiles in any digit system", () => {
    expect(extractCredentials("আমার আইডি sri 2284")).toEqual({ id: "SRI-2284", mobile: null });
    expect(extractCredentials("SRI-2284 ০১৭১১-০০০০০১")).toEqual({ id: "SRI-2284", mobile: "01711000001" });
    expect(extractCredentials("123456789012")).toEqual({ id: "123456789012", mobile: null });
    expect(extractCredentials("+8801711000001")).toEqual({ id: null, mobile: "01711000001" });
    expect(extractCredentials("ফি কত?")).toEqual({ id: null, mobile: null });
  });
  it("reads the formats customers really type: SRI: 2241, registration number 2241", () => {
    expect(extractCredentials("SRI: 2241").id).toBe("SRI-2241");
    expect(extractCredentials("sri:2241").id).toBe("SRI-2241");
    expect(extractCredentials("আমার রেজিস্ট্রেশন নাম্বার ২২৪১").id).toBe("SRI-2241");
    expect(extractCredentials("registration no: 2241").id).toBe("SRI-2241");
    expect(extractCredentials("রেজিস্ট্রেশন করেছি").id).toBeNull();
  });
  it("does not read a mobile out of a 12-digit ID", () => {
    expect(extractCredentials("010000000001").mobile).toBeNull();
  });
});

describe("parseStatus", () => {
  it("accepts the site's shapes and rejects anything else", () => {
    expect(parseStatus({ found: false })).toEqual({ found: false });
    expect(parseStatus(APPLICANT)).toMatchObject({ kind: "applicant", stageLabel: "আবেদন জমা", payment: { status: "due", amountDue: 100, feeLabel: "নিবন্ধন ফি" } });
    expect(parseStatus(STUDENT)).toMatchObject({ kind: "student", dues: { months: 2, amount: 2050, lateFee: 50 } });
    expect(parseStatus({ found: true, kind: "applicant" })).toBeNull();
    expect(parseStatus({ found: "yes" })).toBeNull();
    expect(parseStatus(null)).toBeNull();
  });
});

describe("composeReply", () => {
  it("applicant with a fee due points to the status page, student with dues to the portal", () => {
    const a = composeReply(parseStatus(APPLICANT) as never, "https://academy.saimum.org");
    expect(a).toContain("নিবন্ধন ফি বাকি: ১০০ টাকা");
    expect(a).toContain("https://academy.saimum.org/status-check");
    expect(a).toContain("আগ্রহী");
    const s = composeReply(parseStatus(STUDENT) as never, "https://academy.saimum.org");
    expect(s).toContain("২ মাসের ফি বাকি (অক্টোবর, নভেম্বর): মোট ২০৫০ টাকা");
    expect(s).toContain("দেরি-ফি ৫০ টাকা");
    expect(s).toContain("https://academy.saimum.org/student-profile");
  });
});

describe("settings", () => {
  beforeEach(async () => {
    await t.db.delete(schema.appMeta);
  });
  it("stores the key encrypted and only exposes the last 4 characters", async () => {
    expect(await saveAdmissionSettings(t.db, { enabled: true, baseUrl: "https://academy.saimum.org/x", apiKey: KEY })).toEqual({ ok: true });
    const s = await getAdmissionSettings(t.db);
    expect(s).toEqual({ enabled: true, baseUrl: "https://academy.saimum.org", hasKey: true, keyHint: "kkkk" });
    const raw = await t.db.select().from(schema.appMeta);
    expect(JSON.stringify(raw)).not.toContain(KEY);
    expect((await getActiveAdmission(t.db))?.key).toBe(KEY);
  });
  it("rejects bad addresses and short keys, and cannot switch on without a key", async () => {
    expect(normalizeBaseUrl("http://evil.example")).toBeNull();
    expect(normalizeBaseUrl("http://localhost:8000")).toBe("http://localhost:8000");
    expect((await saveAdmissionSettings(t.db, { enabled: false, baseUrl: "ftp://x" })).ok).toBe(false);
    expect((await saveAdmissionSettings(t.db, { enabled: false, baseUrl: "https://a.example", apiKey: "short" })).ok).toBe(false);
    expect((await saveAdmissionSettings(t.db, { enabled: true, baseUrl: "https://a.example" })).ok).toBe(false);
  });
  it("test button maps 401 / 503 / ok", async () => {
    await saveAdmissionSettings(t.db, { enabled: true, baseUrl: "https://a.example", apiKey: KEY });
    const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await testAdmission(t.db, reply(200, { found: false }))).ok).toBe(true);
    expect(await testAdmission(t.db, reply(401, {}))).toMatchObject({ ok: false, error: expect.stringContaining("401") });
    expect(await testAdmission(t.db, reply(503, {}))).toMatchObject({ ok: false, error: expect.stringContaining("503") });
  });
});

describe("bot flow", () => {
  beforeEach(async () => {
    await t.db.delete(schema.appMeta);
    await t.db.delete(schema.contacts);
    await t.db.delete(schema.channels);
    await t.db.insert(schema.channels).values({ type: "whatsapp", name: "WA", externalId: "PNID", status: "active", accessTokenEncrypted: encryptSecret("TOK"), isTest: true, botEnabled: true });
  });
  const inbound = (text: string, id: string, ts: number): NormalizedMessage => ({
    channelType: "whatsapp", channelExternalId: "PNID", externalId: id, contactExternalId: "8801711111111", contactName: "Rahim",
    direction: "inbound", source: "api", type: "text", text, timestamp: new Date(ts),
  });
  function setup(site: (body: { id: string; mobile: string }) => Response | Promise<Response> | Error) {
    const send = vi.fn().mockImplementation(async () => ({ externalId: `bot-${Math.random()}` }));
    const calls: { id: string; mobile: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ ...body, auth: (init.headers as Record<string, string>).Authorization });
      const r = site(body);
      if (r instanceof Error) throw r;
      return r;
    });
    const deps: RunDeps = { send: { adapterFor: () => ({ sendText: send }), now: () => NOW }, now: () => NOW, office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" }, ai: null, humanWaitMinutes: 0 };
    let n = 0;
    const receive = async (text: string) => {
      const r = await ingestEvents(t.db, { messages: [inbound(text, `m${++n}`, NOW.getTime() - 600_000 + n * 1000)], statuses: [] });
      await processNewInbound(t.db, deps, r.newInbound, vi.fn());
    };
    const sent = () => send.mock.calls.map((c) => String(c[0].text ?? c[0].body ?? c[0]));
    return { send, receive, calls, sent };
  }
  const on = () => saveAdmissionSettings(t.db, { enabled: true, baseUrl: "https://academy.saimum.org", apiKey: KEY });
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

  it("does nothing while switched off", async () => {
    const s = setup(() => ok(APPLICANT));
    await s.receive("SRI-2284 01711000001");
    expect(s.calls).toHaveLength(0);
  });

  it("asks for the mobile after an ID, then answers with the site's data and saves a staff snapshot", async () => {
    await on();
    const s = setup((b) => (b.mobile === "01711000001" ? ok(APPLICANT) : ok({ found: false })));
    await s.receive("আমার রেজিস্ট্রেশন নম্বর SRI-2284");
    expect(s.calls.map((c) => c.mobile)).toEqual(["8801711111111"]); // the sender's own number first
    expect(JSON.stringify(s.send.mock.calls)).toContain(ASK_MOBILE);
    await s.receive("01711000001");
    expect(s.calls[1]).toEqual({ id: "SRI-2284", mobile: "01711000001", auth: `Bearer ${KEY}` });
    expect(JSON.stringify(s.send.mock.calls)).toContain("নিবন্ধন ফি বাকি");
    const [c] = await t.db.select().from(schema.contacts);
    expect(c.admissionKind).toBe("applicant");
    expect(c.admissionSnapshot).toMatchObject({ paymentStatus: "due", amountDue: 100 });
    expect(JSON.stringify(c.admissionSnapshot)).not.toContain("2284");
    expect(JSON.stringify(c.admissionSnapshot)).not.toContain("01711000001");
  });

  it("with only an ID, tries the number the customer writes from before asking for the mobile", async () => {
    await on();
    const s = setup((b) => (b.mobile === "8801711111111" ? ok(APPLICANT) : ok({ found: false })));
    await s.receive("SRI: 2241");
    expect(s.calls).toEqual([{ id: "SRI-2241", mobile: "8801711111111", auth: `Bearer ${KEY}` }]);
    expect(JSON.stringify(s.send.mock.calls)).toContain("নিবন্ধন ফি বাকি");
  });

  it("if the sender number does not match, it asks for the mobile and that is not a wrong attempt", async () => {
    await on();
    const s = setup((b) => (b.mobile === "01722222222" ? ok(APPLICANT) : ok({ found: false })));
    await s.receive("SRI-2241");
    expect(JSON.stringify(s.send.mock.calls)).toContain(ASK_MOBILE);
    await s.receive("01722222222");
    expect(JSON.stringify(s.send.mock.calls)).toContain("নিবন্ধন ফি বাকি");
    expect(JSON.stringify(s.send.mock.calls)).not.toContain(NOT_MATCHED);
  });

  it("a bare 4-digit number after we asked is completed to SRI-n, and the customer is told the full number", async () => {
    await on();
    const s = setup(() => ok(APPLICANT));
    await s.receive("আমার পেমেন্ট হয়েছে কি না দেখুন");
    expect(s.calls).toHaveLength(0);
    await s.receive("ফি দিয়েছি");
    // the AI would ask for the number; simulate that ask having been sent by the bot
    const [c] = await t.db.select().from(schema.conversations);
    await t.db.insert(schema.messages).values({ conversationId: c.id, channelId: c.channelId, direction: "outbound", source: "api", type: "text", body: ASK_ID, status: "sent", sentByBot: true, sentAt: new Date(NOW.getTime() - 1000) });
    await s.receive("২২৪১");
    expect(s.calls[0]).toMatchObject({ id: "SRI-2241", mobile: "8801711111111" });
    expect(JSON.stringify(s.send.mock.calls)).toContain("আপনার সম্পূর্ণ রেজিস্ট্রেশন নম্বর SRI-2241");
  });

  it("a bare number when we did not ask for one is not treated as an ID", async () => {
    await on();
    const s = setup(() => ok(APPLICANT));
    await s.receive("2241");
    expect(s.calls).toHaveLength(0);
  });

  it("a pasted payment SMS without a number gets one short ask for the registration number, not a handoff", async () => {
    await on();
    const s = setup(() => ok(APPLICANT));
    await s.receive("Payment successful. TrxID 9A8B7C amount 100 BDT");
    expect(s.sent().join("")).toContain(ASK_ID);
    const [conv] = await t.db.select().from(schema.conversations);
    expect(conv.needsHuman).toBe(false);
    await s.receive("TrxID 9A8B7C again");
    expect(s.send.mock.calls.filter((c) => JSON.stringify(c).includes("রেজিস্ট্রেশন নম্বরটা লিখুন"))).toHaveLength(1);
  });

  it("a payment screenshot gets one ask for the registration number", async () => {
    await on();
    const s = setup(() => ok(APPLICANT));
    const r = await ingestEvents(t.db, { messages: [{ ...inbound("", "img1", NOW.getTime() - 5000), type: "image", text: undefined } as NormalizedMessage], statuses: [] });
    await processNewInbound(t.db, { send: { adapterFor: () => ({ sendText: s.send }), now: () => NOW }, now: () => NOW, office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" }, ai: null, humanWaitMinutes: 0 }, r.newInbound, vi.fn());
    expect(s.sent().join("")).toContain(ASK_ID_IMAGE);
  });

  it("a new kind from the site (e.g. a workshop student) works as long as it has payment or dues", async () => {
    await on();
    const s = setup(() => ok({ ...APPLICANT, kind: "workshop_student" }));
    await s.receive("SRI-5 01711000001");
    expect(JSON.stringify(s.send.mock.calls)).toContain("নিবন্ধন ফি বাকি");
    const [c] = await t.db.select().from(schema.contacts);
    expect(c.admissionKind).toBe("workshop_student");
  });

  it("a stray mobile number in normal chat does not trigger a lookup", async () => {
    await on();
    const s = setup(() => ok(APPLICANT));
    await s.receive("আমার ফোন 01711000001");
    expect(s.calls).toHaveLength(0);
  });

  it("a wrong match says nothing specific, and the third miss hands over to a person", async () => {
    await on();
    const s = setup(() => ok({ found: false }));
    await s.receive("SRI-1 01711000001");
    await s.receive("SRI-2 01711000001");
    expect(JSON.stringify(s.send.mock.calls)).toContain(NOT_MATCHED);
    await s.receive("SRI-3 01711000001");
    const [conv] = await t.db.select().from(schema.conversations).where(eq(schema.conversations.status, "open"));
    expect(conv.needsHuman).toBe(true);
    expect(s.sent().join("")).toContain("প্রতিনিধি");
    expect((await t.db.select().from(schema.contacts))[0].admissionKind).toBeNull();
  });

  it("when the site is down: no guess, a person is flagged", async () => {
    await on();
    const s = setup(() => new Error("network"));
    await s.receive("SRI-2284 01711000001");
    const [conv] = await t.db.select().from(schema.conversations);
    expect(conv.needsHuman).toBe(true);
    expect(s.sent().join("")).toContain("তথ্য আনতে পারছি না");
  });

  it("a malformed answer from the site is treated as unavailable", async () => {
    await on();
    const s = setup(() => ok({ found: true, kind: "alien" }));
    await s.receive("SRI-2284 01711000001");
    expect(s.sent().join("")).toContain("তথ্য আনতে পারছি না");
  });
});
