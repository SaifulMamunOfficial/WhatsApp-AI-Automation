import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { ingestEvents } from "@/core/inbox/ingest";
import { processNewInbound, runAutomationForMessage, type RunDeps } from "@/core/automation/run";
import { sendReply } from "@/core/inbox/send";
import { setConversationStatus } from "@/core/inbox/mutations";
import { listConversations } from "@/core/inbox/queries";
import { AiProviderError, type AiProvider } from "@/core/ai/providers";
import { addArticle, deleteArticle, saveAiSettings, setArticleEnabled, updateArticle } from "@/core/ai/admin";
import { decideAutomation, type AutomationContext } from "@/core/automation/engine";
import type { NormalizedMessage } from "@/channels/types";
import { DEFAULT_BOT_NAME, getBotName, parseBotName, setBotName } from "@/core/automation/bot-name";
import { buildSystemPrompt } from "@/core/ai/answer";
import { getAiInstructions } from "@/core/ai/instructions";
import { subscribeInbox, type InboxEvent } from "@/core/inbox/events";
import { getLastAiError } from "@/core/ai/last-error";
import { DEFAULT_VOICE_REPLY_TEXT, getVoiceReplySettings, setVoiceReplySettings } from "@/core/automation/voice";
import { createTestDb } from "./helpers/test-db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const NOW = new Date("2026-03-10T08:00:00Z"); // 14:00 Dhaka, office hours
const HANDOFF = "একজন প্রতিনিধি শীঘ্রই উত্তর দেবেন।";

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = "9".repeat(64);
  t = await createTestDb();
}, 60_000);
afterAll(async () => t.close());

beforeEach(async () => {
  await t.db.delete(schema.automations);
  await t.db.delete(schema.knowledgeBase);
  await t.db.delete(schema.contacts);
  await t.db.delete(schema.channels);
  await t.db.insert(schema.channels).values({ type: "whatsapp", name: "WA", externalId: "PNID", status: "active", accessTokenEncrypted: encryptSecret("TOK"), isTest: true, botEnabled: true });
  await t.db.insert(schema.knowledgeBase).values([
    { title: "কোর্স ফি", content: "ইলেকট্রিক্যাল ডিপ্লোমা কোর্সের ফি ৫০০০ টাকা।" },
    { title: "ঠিকানা", content: "অফিস মিরপুর, ঢাকা।" },
  ]);
  await saveAiSettings(t.db, { enabled: true, handoffText: HANDOFF, maxRepliesPerHour: 3 });
  await t.db.insert(schema.automations).values({ kind: "welcome", name: "w", priority: 10, config: { text: "স্বাগতম", idleHours: 72 } });
  await t.db.insert(schema.automations).values({ kind: "keyword", name: "k", priority: 20, config: { keywords: ["menu"], reply: "মেনু: ১ ফি" } });
});

const inbound = (text: string, id: string, ts = NOW.getTime() - 60_000): NormalizedMessage => ({
  channelType: "whatsapp", channelExternalId: "PNID", externalId: id, contactExternalId: "8801711111111", contactName: "Rahim",
  direction: "inbound", source: "api", type: "text", text, timestamp: new Date(ts),
});

function setup(reply: string | Error | null | "NO_PROVIDER", humanWaitMinutes = 0) {
  const send = vi.fn().mockImplementation(async () => ({ externalId: `bot-${Math.random()}` }));
  const complete = vi.fn().mockImplementation(async () => {
    if (reply instanceof Error) throw reply;
    return reply as string;
  });
  const ai: AiProvider | null = reply === "NO_PROVIDER" ? null : { name: "anthropic", complete };
  const deps: RunDeps = { send: { adapterFor: () => ({ sendText: send }), now: () => NOW }, now: () => NOW, office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" }, ai, humanWaitMinutes };
  const receive = async (m: NormalizedMessage) => {
    const r = await ingestEvents(t.db, { messages: [m], statuses: [] });
    const log = vi.fn();
    await processNewInbound(t.db, deps, r.newInbound, log);
    return log;
  };
  return { send, complete, receive, deps };
}
const conv = async () => (await t.db.select().from(schema.conversations))[0];
const ANSWER = '{"answer":"ফি ৫০০০ টাকা।","handoff":false,"reason":"kb"}';

describe("AI bot", () => {
  it("waits for a person first: no AI call within the wait, then answers if nobody replied", async () => {
    const { send, complete, receive } = setup(ANSWER, 5);
    await receive(inbound("ফি কত?", "w1")); // 1 minute old
    expect(complete).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const c = await conv();
    const later = setup(ANSWER, 5);
    later.deps.now = () => new Date(NOW.getTime() + 5 * 60_000);
    await runAutomationForMessage(t.db, later.deps, { conversationId: c.id, messageExternalId: "w1" });
    expect(later.send).toHaveBeenCalledTimes(1);
    expect(later.send.mock.calls[0][0].text).toBe("ফি ৫০০০ টাকা।");
  });

  it("answers from the knowledge base and sends it as a bot reply", async () => {
    const { send, complete, receive } = setup(ANSWER);
    await receive(inbound("ফি কত?", "m1"));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0].system).toContain("ফি ৫০০০ টাকা");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toBe("ফি ৫০০০ টাকা।");
    const c = await conv();
    expect(c).toMatchObject({ needsHuman: false, botPaused: false });
  });

  it("lays out answers for the channel and follows the admin's instructions", async () => {
    const first = setup(ANSWER);
    await first.receive(inbound("ফি কত?", "f1"));
    const plain = first.complete.mock.calls[0][0].system as string;
    expect(plain).toContain("উত্তর সাজানোর নিয়ম");
    expect(plain).toContain("এটা WhatsApp"); // the test channel is WhatsApp: *bold* allowed
    expect(plain).not.toContain("<admin_instructions>");

    expect(await saveAiSettings(t.db, { enabled: true, handoffText: HANDOFF, maxRepliesPerHour: 3, instructions: "x".repeat(2001) })).toMatchObject({ ok: false });
    expect(await getAiInstructions(t.db)).toBe("");
    expect(await saveAiSettings(t.db, { enabled: true, handoffText: HANDOFF, maxRepliesPerHour: 3, instructions: "  শেষে ফোন নম্বর দিও  " })).toEqual({ ok: true });
    expect(await getAiInstructions(t.db)).toBe("শেষে ফোন নম্বর দিও");
    const second = setup(ANSWER);
    await second.receive(inbound("আর ঠিকানা?", "f2", NOW.getTime() - 30_000));
    expect(second.complete.mock.calls[0][0].system).toContain("<admin_instructions>\nশেষে ফোন নম্বর দিও\n</admin_instructions>");

    // Leaving the box empty clears them; saving without the field keeps them.
    await saveAiSettings(t.db, { enabled: true, handoffText: HANDOFF, maxRepliesPerHour: 3 });
    expect(await getAiInstructions(t.db)).toBe("শেষে ফোন নম্বর দিও");
    await saveAiSettings(t.db, { enabled: true, handoffText: HANDOFF, maxRepliesPerHour: 3, instructions: "" });
    expect(await getAiInstructions(t.db)).toBe("");
  });

  it("introduces itself by the bot name (default Morujhor), which admins can change", async () => {
    expect(await getBotName(t.db)).toBe(DEFAULT_BOT_NAME);
    const first = setup(ANSWER);
    await first.receive(inbound("তোমার নাম কী?", "n1"));
    expect(first.complete.mock.calls[0][0].system).toContain("Morujhor (Office Assistant)");

    expect(await setBotName(t.db, "   ")).toMatchObject({ ok: false });
    expect(await setBotName(t.db, "x".repeat(61))).toMatchObject({ ok: false });
    expect(await setBotName(t.db, "  Saimum   Helper ")).toEqual({ ok: true });
    expect(await getBotName(t.db)).toBe("Saimum Helper");
    const second = setup(ANSWER);
    await second.receive(inbound("আর ঠিকানা?", "n2", NOW.getTime() - 30_000));
    expect(second.complete.mock.calls[0][0].system).toContain('"Saimum Helper"');
    await setBotName(t.db, DEFAULT_BOT_NAME);
  });

  it("staff drafts carry no bot name", () => {
    expect(buildSystemPrompt([])).not.toContain(DEFAULT_BOT_NAME);
    expect(parseBotName(42)).toBeNull();
  });

  it("keyword rules win and the AI is not even called", async () => {
    const { send, complete, receive } = setup(ANSWER);
    await receive(inbound("menu", "m1"));
    expect(send.mock.calls[0][0].text).toBe("মেনু: ১ ফি");
    expect(complete).not.toHaveBeenCalled();
  });

  it("on handoff: flags 'needs a human', tells the customer, and keeps answering what it can", async () => {
    const { send, complete, receive } = setup('{"answer":null,"handoff":true,"reason":"অভিযোগ"}');
    await receive(inbound("আমার টাকা ফেরত চাই", "m1", NOW.getTime() - 60_000));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toBe(HANDOFF);
    expect(await conv()).toMatchObject({ needsHuman: true, botPaused: false, status: "open" });

    // The next question is in the knowledge base: answered, and the flag stays for staff.
    complete.mockResolvedValueOnce(ANSWER);
    await receive(inbound("ভর্তি ফি কত?", "m2", NOW.getTime() - 30_000));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].text).toBe("ফি ৫০০০ টাকা।");
    expect(await conv()).toMatchObject({ needsHuman: true });
  });

  it("sends the handoff message at most once a day, even when staff wrote in between", async () => {
    const { send, complete, receive } = setup('{"answer":null,"handoff":true,"reason":"জানি না"}');
    await receive(inbound("হোস্টেল আছে?", "h1", NOW.getTime() - 90_000));
    expect(send).toHaveBeenCalledTimes(1);

    // A message from the phone app (staff) clears the flag; the customer asks something else the AI
    // cannot answer: flagged again, but not told the same thing a second time.
    await ingestEvents(t.db, { statuses: [], messages: [{ ...inbound("দেখছি", "ph1", NOW.getTime() - 80_000), direction: "outbound", source: "phone_app", contactName: undefined }] });
    expect(await conv()).toMatchObject({ needsHuman: false, botPaused: true });
    await receive(inbound("আর বাস সার্ভিস?", "h2", NOW.getTime() - 60_000));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await conv()).toMatchObject({ needsHuman: true });

    // A day later the message may go again.
    const later = setup('{"answer":null,"handoff":true}');
    const at = new Date(NOW.getTime() + 25 * 60 * 60_000);
    later.deps.now = () => at;
    later.deps.send.now = () => at;
    await later.receive(inbound("ক্যান্টিন আছে?", "h3", at.getTime() - 10_000));
    expect(later.send).toHaveBeenCalledTimes(1);
    expect(later.send.mock.calls[0][0].text).toBe(HANDOFF);
  });

  it("an early WhatsApp echo of the bot's own handoff does not count as a person replying", async () => {
    const { send, complete, receive, deps } = setup('{"answer":null,"handoff":true}');
    // Meta echoes the message back before the send call returns its id.
    deps.send.adapterFor = () => ({
      sendText: async (p: { text: string }) => {
        await ingestEvents(t.db, { statuses: [], messages: [{ ...inbound(p.text, "echo-wamid"), direction: "outbound", source: "phone_app", contactName: undefined, timestamp: NOW }] });
        return { externalId: "echo-wamid" };
      },
    });
    await receive(inbound("হোস্টেল আছে?", "e1"));
    expect(await conv()).toMatchObject({ needsHuman: true, botPaused: false });
    const rows = await t.db.select().from(schema.messages).where(eq(schema.messages.direction, "outbound"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ externalId: "echo-wamid", source: "api", sentByBot: true, body: HANDOFF });

    // The customer writes again: the AI tries, still cannot answer, and nothing more is sent.
    await receive(inbound("কেউ আছেন?", "e2", NOW.getTime() - 30_000));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
    expect((await t.db.select().from(schema.messages).where(eq(schema.messages.direction, "outbound")))).toHaveLength(1);

    // A real reply typed on the phone still pauses the bot and clears the flag.
    await ingestEvents(t.db, { statuses: [], messages: [{ ...inbound("আসছি", "phone1"), direction: "outbound", source: "phone_app", contactName: undefined, timestamp: NOW }] });
    expect(await conv()).toMatchObject({ needsHuman: false, botPaused: true });
  });

  it("the prompt keeps chit-chat and 'you answer' messages away from handoff", () => {
    const prompt = buildSystemPrompt([]);
    expect(prompt).toContain("handoff করবে না যদি মেসেজে কোনো নির্দিষ্ট প্রশ্ন না থাকে");
    expect(prompt).toContain("গ্রাহক সত্যিই মানুষ চাইলে তবেই");
  });

  it("a voice message is flagged for a person and the customer is told once, until a person writes", async () => {
    const voice = (id: string, ts: number): NormalizedMessage => ({ ...inbound("", id, ts), type: "audio", text: undefined });
    const { send, complete, receive } = setup(ANSWER);
    await receive(voice("v1", NOW.getTime() - 90_000));
    expect(complete).not.toHaveBeenCalled(); // the AI cannot hear it
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toBe(DEFAULT_VOICE_REPLY_TEXT); // instead of the welcome
    expect(await conv()).toMatchObject({ needsHuman: true, botPaused: false });

    await receive(voice("v2", NOW.getTime() - 80_000));
    expect(send).toHaveBeenCalledTimes(1); // not again
    await receive(inbound("ফি কত?", "v3", NOW.getTime() - 70_000));
    expect(send).toHaveBeenCalledTimes(2); // a written question still gets the AI's answer
    expect(send.mock.calls[1][0].text).toBe("ফি ৫০০০ টাকা।");

    // A person answered: the next voice message gets the notice again.
    const [u] = await t.db.insert(schema.users).values({ email: "v@x.com", name: "V", passwordHash: "x", role: "agent" }).returning({ id: schema.users.id });
    await sendReply(t.db, { adapterFor: () => ({ sendText: async () => ({ externalId: "vh1" }) }), now: () => new Date(NOW.getTime() + 1_000) }, { conversationId: (await conv()).id, text: "শুনছি", sender: "human", userId: u.id });
    await t.db.update(schema.conversations).set({ botPaused: false });
    const later = setup(ANSWER);
    const at = new Date(NOW.getTime() + 10_000);
    later.deps.now = () => at;
    later.deps.send.now = () => at;
    await later.receive(voice("v4", NOW.getTime() + 5_000));
    expect(later.send).toHaveBeenCalledTimes(1);
    expect(later.send.mock.calls[0][0].text).toBe(DEFAULT_VOICE_REPLY_TEXT);
  });

  it("a voice message alerts staff at once but waits for a person before telling the customer", async () => {
    const { send, receive } = setup(ANSWER, 5);
    await receive({ ...inbound("", "w1"), type: "audio", text: undefined }); // 1 minute old
    expect(send).not.toHaveBeenCalled();
    expect(await conv()).toMatchObject({ needsHuman: true });

    // Someone answered within the wait: no notice, and the flag their reply cleared stays cleared.
    const [u] = await t.db.insert(schema.users).values({ email: "w@x.com", name: "W", passwordHash: "x", role: "agent" }).returning({ id: schema.users.id });
    await sendReply(t.db, { adapterFor: () => ({ sendText: async () => ({ externalId: "wh1" }) }), now: () => NOW }, { conversationId: (await conv()).id, text: "শুনছি", sender: "human", userId: u.id });
    await t.db.update(schema.conversations).set({ botPaused: false });
    const later = setup(ANSWER, 5);
    later.deps.now = () => new Date(NOW.getTime() + 5 * 60_000);
    const r = await runAutomationForMessage(t.db, later.deps, { conversationId: (await conv()).id, messageExternalId: "w1" });
    expect(r.decision).toEqual({ action: "none", reason: "human_replied" });
    expect(later.send).not.toHaveBeenCalled();
    expect((await conv()).needsHuman).toBe(false);
  });

  it("admins can turn the voice notice off or change its text", async () => {
    expect(await getVoiceReplySettings(t.db)).toEqual({ enabled: true, text: DEFAULT_VOICE_REPLY_TEXT });
    expect((await setVoiceReplySettings(t.db, { enabled: true, text: "  " })).ok).toBe(false);
    expect((await setVoiceReplySettings(t.db, { enabled: true, text: "x".repeat(1001) })).ok).toBe(false);
    expect(await setVoiceReplySettings(t.db, { enabled: false, text: " ভয়েস পেয়েছি " })).toEqual({ ok: true });
    expect(await getVoiceReplySettings(t.db)).toEqual({ enabled: false, text: "ভয়েস পেয়েছি" });

    // Off: a first voice message gets the welcome again and is not flagged.
    const { send, receive } = setup(ANSWER);
    await receive({ ...inbound("", "off1"), type: "audio", text: undefined });
    expect(send.mock.calls[0][0].text).toBe("স্বাগতম");
    expect((await conv()).needsHuman).toBe(false);
    await t.db.delete(schema.appMeta);
  });

  it("alerts open tabs once when a conversation first needs a person", async () => {
    const events: InboxEvent[] = [];
    const stop = subscribeInbox((e) => events.push(e));
    try {
      const { receive } = setup('{"answer":null,"handoff":true}');
      await receive(inbound("অভিযোগ আছে", "al1"));
      const c = await conv();
      expect(events.filter((e) => e.needsHuman)).toEqual([{ type: "conversation", conversationId: c.id, needsHuman: true }]);
      // Already waiting for a person: a provider failure on a later message does not ring again.
      await t.db.update(schema.conversations).set({ botPaused: false }).where(eq(schema.conversations.id, c.id));
      const failing = setup(new AiProviderError("down", 500));
      await failing.receive(inbound("কেউ আছেন?", "al2", NOW.getTime() - 30_000));
      expect(failing.complete).toHaveBeenCalledTimes(1);
      expect(await conv()).toMatchObject({ needsHuman: true });
      expect(events.filter((e) => e.needsHuman)).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it("a person's reply clears the flag; so does closing the conversation", async () => {
    const { receive } = setup('{"answer":null,"handoff":true}');
    await receive(inbound("complain", "m1"));
    expect((await conv()).needsHuman).toBe(true);
    const [u] = await t.db.insert(schema.users).values({ email: "a@x.com", name: "A", passwordHash: "x", role: "agent" }).returning({ id: schema.users.id });
    const r = await sendReply(t.db, { adapterFor: () => ({ sendText: async () => ({ externalId: "h1" }) }), now: () => NOW }, { conversationId: (await conv()).id, text: "দেখছি", sender: "human", userId: u.id });
    expect(r.ok).toBe(true);
    expect((await conv()).needsHuman).toBe(false);

    await t.db.update(schema.conversations).set({ needsHuman: true });
    await setConversationStatus(t.db, (await conv()).id, "closed");
    expect((await conv()).needsHuman).toBe(false);

    await t.db.update(schema.conversations).set({ needsHuman: true });
    await ingestEvents(t.db, { statuses: [], messages: [{ ...inbound("x", "echo1"), direction: "outbound", source: "phone_app", contactName: undefined }] });
    expect((await conv()).needsHuman).toBe(false); // answered from the phone
  });

  it("the inbox can list only conversations that need a person", async () => {
    const { receive } = setup('{"answer":null,"handoff":true}');
    await receive(inbound("complain", "m1"));
    await ingestEvents(t.db, { statuses: [], messages: [{ ...inbound("hi", "o1"), contactExternalId: "8801822222222", contactName: "Other" }] });
    const all = await listConversations(t.db, {}, "00000000-0000-0000-0000-000000000000");
    const needs = await listConversations(t.db, { needsHuman: true }, "00000000-0000-0000-0000-000000000000");
    expect(all).toHaveLength(2);
    expect(needs.map((c) => c.identityExternalId)).toEqual(["8801711111111"]);
  });

  it("a provider failure never blocks the customer silently: flagged for staff, plain rules still apply", async () => {
    const { send, receive } = setup(new AiProviderError("overloaded", 529));
    const log = await receive(inbound("ফি কত?", "m1")); // first message: the welcome is the fallback
    expect(log).toHaveBeenCalledWith(expect.stringContaining("AI failed: overloaded"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toBe("স্বাগতম");
    expect(await conv()).toMatchObject({ needsHuman: true, botPaused: false });
    // Admins can see why on the Configuration page.
    expect(await getLastAiError(t.db)).toMatchObject({ provider: "anthropic", error: "overloaded" });
  });

  it("an unparseable model reply becomes a handoff, not a garbled message", async () => {
    const { send, receive } = setup("দুঃখিত, আমি জানি না");
    await receive(inbound("ফি কত?", "m1"));
    expect(send.mock.calls[0][0].text).toBe(HANDOFF);
    expect((await conv()).needsHuman).toBe(true);
  });

  it("hands over after too many AI replies in an hour (loop/cost guard)", async () => {
    const { send, complete, receive } = setup(ANSWER);
    for (let i = 1; i <= 3; i++) await receive(inbound(`ফি কত? ${i}`, `m${i}`, NOW.getTime() - (10 - i) * 60_000));
    expect(complete).toHaveBeenCalledTimes(3);
    await receive(inbound("আরেকবার", "m4", NOW.getTime() - 10_000));
    expect(complete).toHaveBeenCalledTimes(3); // no 4th model call
    expect(send.mock.calls.at(-1)![0].text).toBe(HANDOFF);
    expect((await conv()).needsHuman).toBe(true);
  });

  it("does nothing special without a provider or without any enabled knowledge", async () => {
    const none = setup("NO_PROVIDER");
    await none.receive(inbound("ফি কত?", "m1"));
    expect(none.send.mock.calls[0][0].text).toBe("স্বাগতম"); // plain rules continue
    expect((await conv()).needsHuman).toBe(false);

    await t.db.delete(schema.contacts);
    await t.db.update(schema.knowledgeBase).set({ enabled: false });
    const empty = setup(ANSWER);
    await empty.receive(inbound("ফি কত?", "m2"));
    expect(empty.complete).not.toHaveBeenCalled();
  });

  it("respects the AI switch and never answers non-text messages with the AI", async () => {
    await t.db.update(schema.automations).set({ enabled: false }).where(eq(schema.automations.kind, "ai"));
    const off = setup(ANSWER);
    await off.receive(inbound("ফি কত?", "m1"));
    expect(off.complete).not.toHaveBeenCalled();

    await t.db.update(schema.automations).set({ enabled: true }).where(eq(schema.automations.kind, "ai"));
    await t.db.delete(schema.contacts);
    const on = setup(ANSWER);
    await on.receive({ ...inbound("১", "m2"), type: "image", text: "ছবি" });
    expect(on.complete).not.toHaveBeenCalled();
  });
});

describe("engine: AI priority", () => {
  const ctx = (over: Partial<AutomationContext> = {}): AutomationContext => ({
    channel: { id: "c", botEnabled: true }, conversation: { botPaused: false },
    message: { direction: "inbound", source: "api", type: "text", text: "ফি কত?" },
    inboundCount: 1, previousActivityAt: null, lastBotReplyAt: null, now: NOW,
    office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" }, aiAvailable: true, ...over,
  });
  const ai = { id: "ai", kind: "ai" as const, priority: 50, channelId: null, config: { handoffText: "H", maxRepliesPerHour: 6 } };
  const welcome = { id: "w", kind: "welcome" as const, priority: 10, channelId: null, config: { text: "W", idleHours: 72 } };
  const kw = { id: "k", kind: "keyword" as const, priority: 20, channelId: null, config: { keywords: ["ফি"], match: "contains" as const, reply: "K" } };

  it("AI beats the welcome, keywords beat the AI, and AI needs availability", () => {
    expect(decideAutomation([welcome, ai], ctx()).action).toBe("ai");
    expect(decideAutomation([welcome, ai, kw], ctx()).action).toBe("reply");
    expect(decideAutomation([welcome, ai], ctx({ aiAvailable: false }))).toMatchObject({ action: "reply", kind: "welcome" });
    expect(decideAutomation([ai], ctx({ conversation: { botPaused: true } }))).toEqual({ action: "none", reason: "bot_paused" });
  });
});

describe("knowledge admin", () => {
  it("adds, updates, toggles and deletes articles with validation", async () => {
    expect((await addArticle(t.db, { title: " ", content: "x" })).ok).toBe(false);
    expect((await addArticle(t.db, { title: "t", content: "x".repeat(30_001) })).ok).toBe(false);
    // A long history fits, and browser line breaks (CR LF) count as one character each:
    // 30,898 characters as submitted, 29,869 as typed.
    const history = Array.from({ length: 1030 }, () => "ক".repeat(28)).join("\r\n");
    expect(history.length).toBeGreaterThan(30_000);
    expect((await addArticle(t.db, { title: "ইতিহাস", content: history })).ok).toBe(true);
    const saved = (await t.db.select().from(schema.knowledgeBase)).find((a) => a.title === "ইতিহাস")!;
    expect(saved.content).not.toContain("\r");
    expect(saved.content.length).toBe(29_869);
    await deleteArticle(t.db, saved.id);
    expect((await addArticle(t.db, { title: "ভর্তি", content: "১–১০ তারিখ" })).ok).toBe(true);
    const row = (await t.db.select().from(schema.knowledgeBase)).find((a) => a.title === "ভর্তি")!;
    expect((await updateArticle(t.db, row.id, { title: "ভর্তি", content: "১–১৫ তারিখ" })).ok).toBe(true);
    expect((await updateArticle(t.db, row.id, { title: "", content: "x" })).ok).toBe(false);
    expect((await setArticleEnabled(t.db, row.id, false)).ok).toBe(true);
    expect((await t.db.select().from(schema.knowledgeBase).where(eq(schema.knowledgeBase.id, row.id)))[0]).toMatchObject({ content: "১–১৫ তারিখ", enabled: false });
    expect((await deleteArticle(t.db, row.id)).ok).toBe(true);
    const ghost = "00000000-0000-0000-0000-000000000000";
    expect((await deleteArticle(t.db, ghost)).ok).toBe(false);
    expect((await updateArticle(t.db, ghost, { title: "a", content: "b" })).ok).toBe(false);
    expect((await setArticleEnabled(t.db, ghost, true)).ok).toBe(false);
  });

  it("saves AI settings in a single global row, with sane defaults and limits", async () => {
    expect((await saveAiSettings(t.db, { enabled: false })).ok).toBe(true);
    const rows = (await t.db.select().from(schema.automations)).filter((a) => a.kind === "ai");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ enabled: false, config: { maxRepliesPerHour: 6 } });
    expect((rows[0].config as { handoffText: string }).handoffText).toContain("প্রতিনিধি");
    expect((await saveAiSettings(t.db, { enabled: true, maxRepliesPerHour: 0 })).ok).toBe(false);
    expect((await saveAiSettings(t.db, { enabled: true, maxRepliesPerHour: 61 })).ok).toBe(false);
  });
});
