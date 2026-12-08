import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { ingestEvents } from "@/core/inbox/ingest";
import { askConsentIfDue } from "@/core/automation/consent";
import { saveConsentAutomation } from "@/core/automation/admin";
import { CONSENT_NO_ID, CONSENT_YES_ID, DEFAULT_CONSENT_NO_REPLY, DEFAULT_CONSENT_YES_REPLY } from "@/core/automation/config";
import { runAutomationForMessage } from "@/core/automation/run";
import { CONSENT_QUEUE, consentHandler } from "@/core/jobs/handlers";
import { parseWhatsAppWebhook } from "@/channels/whatsapp/parser";
import { sendWhatsAppButtons } from "@/channels/whatsapp/sender";
import type { NormalizedMessage } from "@/channels/types";
import { createTestDb } from "./helpers/test-db";

// The one-time "do you want broadcasts?" question on a customer's first WhatsApp message,
// and recording the yes/no button tap as consent.

let t: Awaited<ReturnType<typeof createTestDb>>;
const NOW = new Date("2026-03-10T08:00:00Z");
/** The default 30 quiet minutes after the customer's message (sent a minute before NOW). */
const LATER = new Date(NOW.getTime() + 30 * 60_000);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY ??= "d".repeat(64);
  t = await createTestDb();
}, 60_000);
afterAll(async () => t.close());

beforeEach(async () => {
  await t.db.delete(schema.automations);
  await t.db.delete(schema.contacts);
  await t.db.delete(schema.channels);
  // Bot OFF: the consent question is a separate switch and must still work.
  await t.db.insert(schema.channels).values({ type: "whatsapp", name: "WA", externalId: "PNID", status: "active", accessTokenEncrypted: encryptSecret("TOK"), isTest: true, botEnabled: false });
});

let n = 0;
const inbound = (over: Partial<NormalizedMessage> = {}): NormalizedMessage => ({
  channelType: "whatsapp",
  channelExternalId: "PNID",
  externalId: `wamid.${++n}`,
  contactExternalId: "8801711111111",
  direction: "inbound",
  source: "api",
  type: "text",
  text: "দাম কত?",
  timestamp: new Date(NOW.getTime() - 60_000),
  ...over,
});
const sendButtons = () => vi.fn<(input: { to: string; text: string; header?: string; footer?: string; buttons: { id: string; title: string }[] }) => Promise<{ externalId: string }>>(async () => ({ externalId: `wamid.q${Math.random()}` }));
const contact = async () => (await t.db.select().from(schema.contacts))[0];

async function firstMessage(over: Partial<NormalizedMessage> = {}) {
  const r = await ingestEvents(t.db, { messages: [inbound(over)], statuses: [] });
  return r.newInbound[0];
}

describe("consent question", () => {
  it("is off until an admin turns it on", async () => {
    const target = await firstMessage();
    const send = sendButtons();
    expect(await askConsentIfDue(t.db, { sendButtons: send, now: () => LATER }, target)).toMatchObject({ asked: false, reason: "off" });
    expect(send).not.toHaveBeenCalled();
  });

  it("asks once with yes/no buttons, even with the bot off, and never twice", async () => {
    await saveConsentAutomation(t.db, { text: "খবর পেতে চান?", yes: "হ্যাঁ", no: "না", enabled: true });
    const target = await firstMessage();
    const send = sendButtons();
    expect(await askConsentIfDue(t.db, { sendButtons: send, now: () => LATER }, target)).toMatchObject({ asked: true });
    expect(send.mock.calls[0][0]).toMatchObject({
      to: "8801711111111",
      text: "খবর পেতে চান?",
      buttons: [
        { id: CONSENT_YES_ID, title: "হ্যাঁ" },
        { id: CONSENT_NO_ID, title: "না" },
      ],
    });
    expect((await contact()).consentAskedAt).not.toBeNull();

    // The same job again, and a later message: not asked again.
    expect(await askConsentIfDue(t.db, { sendButtons: send, now: () => LATER }, target)).toMatchObject({ asked: false, reason: "already" });
    const second = await firstMessage();
    expect(await askConsentIfDue(t.db, { sendButtons: send, now: () => LATER }, second)).toMatchObject({ asked: false, reason: "already" });
    expect(send).toHaveBeenCalledTimes(1);

    // It does not count as a reply to the customer: the conversation stays "unreplied".
    const [conv] = await t.db.select().from(schema.conversations);
    expect(conv.lastOutboundMessageAt).toBeNull();
  });

  it("allows another try when the send failed", async () => {
    await saveConsentAutomation(t.db, { text: "খবর পেতে চান?", yes: "হ্যাঁ", no: "না", enabled: true });
    const target = await firstMessage();
    const failing = vi.fn(async () => {
      throw new Error("boom");
    });
    expect(await askConsentIfDue(t.db, { sendButtons: failing, now: () => LATER }, target)).toMatchObject({ asked: false, reason: "send_failed" });
    expect((await contact()).consentAskedAt).toBeNull();
  });

  it("never asks someone who said STOP or already opted in", async () => {
    await saveConsentAutomation(t.db, { text: "খবর পেতে চান?", yes: "হ্যাঁ", no: "না", enabled: true });
    const target = await firstMessage();
    await t.db.update(schema.contacts).set({ optInSource: "customer_stop" });
    expect(await askConsentIfDue(t.db, { sendButtons: sendButtons(), now: () => LATER }, target)).toMatchObject({ asked: false, reason: "already" });
    await t.db.update(schema.contacts).set({ optInSource: null, optedIn: true });
    expect(await askConsentIfDue(t.db, { sendButtons: sendButtons(), now: () => LATER }, target)).toMatchObject({ asked: false, reason: "already" });
  });

  it("records a yes tap as consent and a no tap as declined", async () => {
    await firstMessage();
    await ingestEvents(t.db, { messages: [inbound({ type: "interactive", text: "হ্যাঁ", replyId: CONSENT_YES_ID })], statuses: [] });
    expect(await contact()).toMatchObject({ optedIn: true, optInSource: "customer_button" });

    await ingestEvents(t.db, { messages: [inbound({ type: "interactive", text: "না", replyId: CONSENT_NO_ID })], statuses: [] });
    expect(await contact()).toMatchObject({ optedIn: false, optInSource: "customer_declined" });
  });

  it("ignores taps on other buttons", async () => {
    await firstMessage();
    await ingestEvents(t.db, { messages: [inbound({ type: "interactive", text: "মূল্য", replyId: "price" })], statuses: [] });
    expect(await contact()).toMatchObject({ optedIn: false, optInSource: null });
  });
});

describe("when to ask", () => {
  beforeEach(async () => {
    await t.db.delete(schema.jobs);
    await saveConsentAutomation(t.db, { text: "খবর পেতে চান?", yes: "হ্যাঁ", no: "না", enabled: true });
  });

  it("waits until the conversation has been quiet for the set minutes, then asks with a heading and a footer", async () => {
    const target = await firstMessage();
    const send = sendButtons();
    const early = await askConsentIfDue(t.db, { sendButtons: send, now: () => NOW }, target);
    expect(early).toEqual({ asked: false, reason: "not_yet", dueAt: new Date(NOW.getTime() + 29 * 60_000) });

    // The queued job comes back at that time.
    await consentHandler(t.db, { sendButtons: send, now: () => NOW }, () => {})(target);
    const [job] = await t.db.select().from(schema.jobs);
    expect(job).toMatchObject({ queue: CONSENT_QUEUE, payload: target });
    expect(job.runAt).toEqual(new Date(NOW.getTime() + 29 * 60_000));
    expect(send).not.toHaveBeenCalled();

    await consentHandler(t.db, { sendButtons: send, now: () => LATER }, () => {})(target);
    expect(send.mock.calls[0][0]).toMatchObject({ text: "খবর পেতে চান?", header: "নতুন কোর্স ও ভর্তির খবর", footer: "যেকোনো সময় STOP লিখে বন্ধ করতে পারবেন" });
    const [question] = await t.db.select().from(schema.messages).where(eq(schema.messages.type, "interactive"));
    expect(question.body).toBe("*নতুন কোর্স ও ভর্তির খবর*\nখবর পেতে চান?\n_যেকোনো সময় STOP লিখে বন্ধ করতে পারবেন_\n[হ্যাঁ] [না]");
  });

  it("the delay is an admin setting; an empty heading and footer are left out", async () => {
    await saveConsentAutomation(t.db, { text: "খবর পেতে চান?", yes: "হ্যাঁ", no: "না", enabled: true, header: "", footer: "", delayMinutes: 0 });
    const target = await firstMessage();
    const send = sendButtons();
    expect(await askConsentIfDue(t.db, { sendButtons: send, now: () => NOW }, target)).toMatchObject({ asked: true });
    expect(send.mock.calls[0][0].header).toBeUndefined();
    expect(send.mock.calls[0][0].footer).toBeUndefined();
    expect((await saveConsentAutomation(t.db, { text: "x", yes: "y", no: "n", enabled: true, delayMinutes: 721 })).ok).toBe(false);
    expect((await saveConsentAutomation(t.db, { text: "x", yes: "y", no: "n", enabled: true, header: "h".repeat(61) })).ok).toBe(false);
  });

  it("not when the customer wrote again: their newer message decides", async () => {
    const first = await firstMessage();
    await firstMessage({ timestamp: new Date(NOW.getTime() - 30_000) });
    expect(await askConsentIfDue(t.db, { sendButtons: sendButtons(), now: () => LATER }, first)).toMatchObject({ asked: false, reason: "newer_message" });
  });

  it("not while the customer waits for a person", async () => {
    const target = await firstMessage();
    await t.db.update(schema.conversations).set({ needsHuman: true });
    expect(await askConsentIfDue(t.db, { sendButtons: sendButtons(), now: () => LATER }, target)).toMatchObject({ asked: false, reason: "needs_human" });
    expect((await contact()).consentAskedAt).toBeNull(); // a later conversation can still ask
  });

  it("not while a person has been talking with them", async () => {
    const target = await firstMessage();
    await ingestEvents(t.db, { statuses: [], messages: [inbound({ direction: "outbound", source: "phone_app", text: "দেখছি", timestamp: new Date(LATER.getTime() - 5 * 60_000) })] });
    expect(await askConsentIfDue(t.db, { sendButtons: sendButtons(), now: () => LATER }, target)).toMatchObject({ asked: false, reason: "person_active" });
  });
});

describe("the customer taps a button", () => {
  async function tap(id: string) {
    await firstMessage();
    const msg = inbound({ type: "interactive", text: "হ্যাঁ", replyId: id, raw: { type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: "হ্যাঁ" } } } });
    const r = await ingestEvents(t.db, { messages: [msg], statuses: [] });
    const sendText = vi.fn(async () => ({ externalId: `wamid.c${Math.random()}` }));
    const result = await runAutomationForMessage(t.db, { send: { adapterFor: () => ({ sendText }), now: () => NOW }, now: () => NOW, ai: null, humanWaitMinutes: 0 }, r.newInbound[0]);
    return { sendText, result };
  }

  it("gets a thank-you instead of a bot or AI answer, even with the bot off", async () => {
    const { sendText, result } = await tap(CONSENT_YES_ID);
    expect(result.decision).toEqual({ action: "none", reason: "consent_reply" });
    expect(sendText).toHaveBeenCalledTimes(1);
    expect((sendText.mock.calls[0] as unknown as [{ text: string }])[0].text).toBe(DEFAULT_CONSENT_YES_REPLY);
    expect(await contact()).toMatchObject({ optedIn: true, optInSource: "customer_button" });
    const [conv] = await t.db.select().from(schema.conversations);
    expect(conv.needsHuman).toBe(false);
  });

  it("a no tap gets its own reply", async () => {
    const { sendText } = await tap(CONSENT_NO_ID);
    expect((sendText.mock.calls[0] as unknown as [{ text: string }])[0].text).toBe(DEFAULT_CONSENT_NO_REPLY);
  });
});

describe("WhatsApp plumbing", () => {
  it("parses the tapped button id", () => {
    const { messages } = parseWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "PNID" },
                messages: [{ from: "8801711111111", id: "x", timestamp: "1", type: "interactive", interactive: { type: "button_reply", button_reply: { id: CONSENT_YES_ID, title: "হ্যাঁ" } } }],
              },
            },
          ],
        },
      ],
    });
    expect(messages[0]).toMatchObject({ replyId: CONSENT_YES_ID, text: "হ্যাঁ" });
  });

  it("sends reply buttons in Meta's interactive shape", async () => {
    const f = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.B" }] }), { status: 200 }));
    await sendWhatsAppButtons({ channelExternalId: "PNID", accessToken: "T", to: "8801711111111", text: "Q", buttons: [{ id: "a", title: "A" }] }, { fetchImpl: f });
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "8801711111111",
      type: "interactive",
      interactive: { type: "button", body: { text: "Q" }, action: { buttons: [{ type: "reply", reply: { id: "a", title: "A" } }] } },
    });

    await sendWhatsAppButtons({ channelExternalId: "PNID", accessToken: "T", to: "8801711111111", text: "Q", header: "H", footer: "F", buttons: [{ id: "a", title: "A" }] }, { fetchImpl: f });
    expect(JSON.parse(f.mock.calls[1][1].body).interactive).toEqual({
      type: "button",
      header: { type: "text", text: "H" },
      body: { text: "Q" },
      footer: { text: "F" },
      action: { buttons: [{ type: "reply", reply: { id: "a", title: "A" } }] },
    });
  });
});

