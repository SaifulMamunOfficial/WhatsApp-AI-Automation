import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { sendWhatsAppImage, sendWhatsAppText } from "@/channels/whatsapp/sender";
import { sendMessengerImage, sendMessengerText } from "@/channels/messenger/sender";
import { parseWhatsAppWebhook } from "@/channels/whatsapp/parser";
import { parseMessengerWebhook } from "@/channels/messenger/parser";
import { ingestEvents } from "@/core/inbox/ingest";
import { sendReply } from "@/core/inbox/send";
import { sendImageReply } from "@/core/inbox/send-image";
import { getConversation } from "@/core/inbox/queries";
import type { ChannelAdapter } from "@/channels/types";
import { createTestDb } from "./helpers/test-db";

// "Reply to a specific message" (quoted reply): what goes to Meta, what we read back, what we store.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("senders: a quoted reply", () => {
  const base = { channelExternalId: "PNID", accessToken: "TOKEN", to: "8801711000001", text: "ঠিক আছে" };

  it("WhatsApp text: top-level context.message_id next to the message", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ messages: [{ id: "wamid.OUT" }] }));
    await sendWhatsAppText({ ...base, replyToExternalId: "wamid.IN1" }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "8801711000001",
      context: { message_id: "wamid.IN1" },
      type: "text",
      text: { body: "ঠিক আছে", preview_url: false },
    });
  });

  it("WhatsApp text without a quote has no context", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ messages: [{ id: "wamid.OUT" }] }));
    await sendWhatsAppText(base, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).not.toHaveProperty("context");
  });

  it("WhatsApp picture: the image message carries the context", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json({ id: "MEDIA1" })).mockResolvedValueOnce(json({ messages: [{ id: "wamid.OUT" }] }));
    await sendWhatsAppImage({ ...base, bytes: PNG, mimeType: "image/png", fileName: "a.png", caption: "দেখুন", replyToExternalId: "wamid.IN1" }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({ context: { message_id: "wamid.IN1" }, type: "image", image: { id: "MEDIA1", caption: "দেখুন" } });
  });

  it("Messenger text: top-level reply_to.mid (not inside message)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ message_id: "mid.OUT" }));
    await sendMessengerText({ ...base, to: "PSID1", replyToExternalId: "mid.IN1" }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      recipient: { id: "PSID1" },
      message: { text: "ঠিক আছে" },
      reply_to: { mid: "mid.IN1" },
      messaging_type: "RESPONSE",
    });
  });

  it("Messenger human-agent text keeps its tag and the quote", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ message_id: "mid.OUT" }));
    await sendMessengerText({ ...base, to: "PSID1", humanAgent: true, replyToExternalId: "mid.IN1" }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({ reply_to: { mid: "mid.IN1" }, messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
  });

  it("Messenger picture: a reply_to form field", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ message_id: "mid.OUT" }));
    await sendMessengerImage({ ...base, to: "PSID1", bytes: PNG, mimeType: "image/png", fileName: "a.png", replyToExternalId: "mid.IN1" }, { fetchImpl });
    const form = fetchImpl.mock.calls[0][1].body as FormData;
    expect(JSON.parse(String(form.get("reply_to")))).toEqual({ mid: "mid.IN1" });
  });
});

const waWrap = (field: "messages" | "smb_message_echoes", key: "messages" | "message_echoes", message: Record<string, unknown>) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "1", changes: [{ field, value: { metadata: { phone_number_id: "PNID" }, [key]: [message] } }] }],
});
const fbWrap = (event: Record<string, unknown>) => ({ object: "page", entry: [{ id: "PAGE", time: 1, messaging: [event] }] });

describe("parsers: a message that quotes another", () => {
  it("WhatsApp inbound: context.id", () => {
    const { messages } = parseWhatsAppWebhook(
      waWrap("messages", "messages", { from: "8801711000001", id: "wamid.IN2", timestamp: "1700000000", type: "text", text: { body: "এটা?" }, context: { from: "8801700000000", id: "wamid.OUT1" } }),
    );
    expect(messages[0].replyToExternalId).toBe("wamid.OUT1");
  });

  it("WhatsApp: a forwarded message (context without an id) is not a reply", () => {
    const { messages } = parseWhatsAppWebhook(
      waWrap("messages", "messages", { from: "8801711000001", id: "wamid.IN3", timestamp: "1700000000", type: "text", text: { body: "fwd" }, context: { forwarded: true } }),
    );
    expect(messages[0].replyToExternalId).toBeUndefined();
  });

  it("WhatsApp phone-app echo: context.id", () => {
    const { messages } = parseWhatsAppWebhook(
      waWrap("smb_message_echoes", "message_echoes", { from: "8801700000000", to: "8801711000001", id: "wamid.E1", timestamp: "1700000000", type: "text", text: { body: "হ্যাঁ" }, context: { id: "wamid.IN2" } }),
    );
    expect(messages[0]).toMatchObject({ source: "phone_app", replyToExternalId: "wamid.IN2" });
  });

  it("Messenger inbound and echo: reply_to.mid", () => {
    const inbound = parseMessengerWebhook(
      fbWrap({ sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1, message: { mid: "mid.IN2", text: "এটা?", reply_to: { mid: "mid.OUT1", is_self_reply: false } } }),
    );
    expect(inbound.messages[0].replyToExternalId).toBe("mid.OUT1");
    const echo = parseMessengerWebhook(
      fbWrap({ sender: { id: "PAGE" }, recipient: { id: "PSID1" }, timestamp: 1, message: { mid: "mid.E1", is_echo: true, app_id: 1, text: "হ্যাঁ", reply_to: { mid: "mid.IN2" } } }),
    );
    expect(echo.messages[0]).toMatchObject({ direction: "outbound", replyToExternalId: "mid.IN2" });
    const plain = parseMessengerWebhook(fbWrap({ sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1, message: { mid: "mid.IN3", text: "x" } }));
    expect(plain.messages[0].replyToExternalId).toBeUndefined();
  });
});

describe("storing and sending quoted replies", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    process.env.ENCRYPTION_KEY = "e".repeat(64);
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => t.close());

  const NOW = new Date("2026-03-10T08:00:00Z");
  let wa: string;
  let fb: string;
  let user: string;
  let waIn: string;
  let fbIn: string;
  let waReaction: string;
  let waPending: string;

  beforeEach(async () => {
    await t.db.delete(schema.contacts);
    await t.db.delete(schema.channels);
    await t.db.delete(schema.users);
    const [w, m] = await t.db
      .insert(schema.channels)
      .values([
        { type: "whatsapp", name: "WA", externalId: "PNID", status: "active", isTest: true, accessTokenEncrypted: encryptSecret("TOKEN-1") },
        { type: "messenger", name: "FB", externalId: "PAGE", status: "active", isTest: true, accessTokenEncrypted: encryptSecret("TOKEN-2") },
      ])
      .returning();
    const [c] = await t.db.insert(schema.contacts).values({ name: "Rahim" }).returning();
    const mk = async (channelId: string, ext: string) => {
      const [i] = await t.db.insert(schema.contactIdentities).values({ contactId: c.id, channelId, externalId: ext }).returning();
      const [cv] = await t.db
        .insert(schema.conversations)
        .values({ channelId, contactId: c.id, identityId: i.id, lastCustomerMessageAt: new Date(NOW.getTime() - 3600_000) })
        .returning();
      return cv.id;
    };
    wa = await mk(w.id, "8801711000001");
    fb = await mk(m.id, "PSID1");
    [{ id: user }] = await t.db.insert(schema.users).values({ email: "a@x.org", name: "A", passwordHash: "x", role: "agent" }).returning({ id: schema.users.id });
    const at = new Date(NOW.getTime() - 3600_000);
    const rows = await t.db
      .insert(schema.messages)
      .values([
        { conversationId: wa, channelId: w.id, direction: "inbound", source: "api", type: "text", body: "দাম কত?", externalId: "wamid.IN1", sentAt: at },
        { conversationId: fb, channelId: m.id, direction: "inbound", source: "api", type: "text", body: "hi", externalId: "mid.IN1", sentAt: at },
        { conversationId: wa, channelId: w.id, direction: "inbound", source: "api", type: "reaction", body: "👍", externalId: "wamid.R1", sentAt: at },
        { conversationId: wa, channelId: w.id, direction: "outbound", source: "api", type: "text", body: "…", status: "pending", sentAt: at },
      ])
      .returning({ id: schema.messages.id });
    [waIn, fbIn, waReaction, waPending] = rows.map((r) => r.id);
  });

  const adapter = (externalId: string) => {
    const sendText = vi.fn<ChannelAdapter["sendText"]>(async () => ({ externalId }));
    const sendImage = vi.fn<ChannelAdapter["sendImage"]>(async () => ({ externalId }));
    return { sendText, sendImage, deps: { adapterFor: () => ({ sendText, sendImage }), now: () => NOW } };
  };

  it("ingest stores the quoted id of an incoming reply, even before the quoted message exists", async () => {
    await ingestEvents(
      t.db,
      parseWhatsAppWebhook(waWrap("messages", "messages", { from: "8801711000001", id: "wamid.IN9", timestamp: "1700000000", type: "text", text: { body: "এটা?" }, context: { from: "PN", id: "wamid.NOT_YET" } })),
    );
    const [row] = await t.db.select().from(schema.messages).where(eq(schema.messages.externalId, "wamid.IN9"));
    expect(row.replyToExternalId).toBe("wamid.NOT_YET");
  });

  it("sendReply quotes a WhatsApp message: passes its wamid and records it", async () => {
    const a = adapter("wamid.OUT1");
    const r = await sendReply(t.db, a.deps, { conversationId: wa, text: "৫০০ টাকা", sender: "human", userId: user, replyToMessageId: waIn });
    expect(r.ok).toBe(true);
    expect(a.sendText).toHaveBeenCalledWith(expect.objectContaining({ to: "8801711000001", text: "৫০০ টাকা", replyToExternalId: "wamid.IN1" }));
    const [row] = await t.db.select().from(schema.messages).where(eq(schema.messages.externalId, "wamid.OUT1"));
    expect(row).toMatchObject({ replyToExternalId: "wamid.IN1", status: "sent", sentByUserId: user });
  });

  it("sendReply quotes a Messenger message by mid", async () => {
    const a = adapter("mid.OUT1");
    expect((await sendReply(t.db, a.deps, { conversationId: fb, text: "hello", sender: "human", userId: user, replyToMessageId: fbIn })).ok).toBe(true);
    expect(a.sendText).toHaveBeenCalledWith(expect.objectContaining({ to: "PSID1", replyToExternalId: "mid.IN1" }));
  });

  it("without a quote nothing is passed or stored", async () => {
    const a = adapter("wamid.OUT2");
    await sendReply(t.db, a.deps, { conversationId: wa, text: "x", sender: "human", userId: user });
    expect(a.sendText.mock.calls[0][0]).not.toHaveProperty("replyToExternalId");
    const [row] = await t.db.select().from(schema.messages).where(eq(schema.messages.externalId, "wamid.OUT2"));
    expect(row.replyToExternalId).toBeNull();
  });

  it("refuses to quote another conversation's message, a reaction, an unsent message or an unknown id (sends nothing)", async () => {
    for (const replyToMessageId of [fbIn, waReaction, waPending, "00000000-0000-4000-8000-000000000000"]) {
      const a = adapter("wamid.X");
      const r = await sendReply(t.db, a.deps, { conversationId: wa, text: "x", sender: "human", userId: user, replyToMessageId });
      expect(r).toMatchObject({ ok: false, code: "reply_target" });
      expect(a.sendText).not.toHaveBeenCalled();
    }
  });

  it("an echo that arrived first keeps the quote when our send merges into it", async () => {
    // Messenger echoes our own message (with reply_to) before the Send API call returns.
    const a = adapter("mid.ECHO1");
    a.sendText.mockImplementationOnce(async () => {
      await ingestEvents(
        t.db,
        parseMessengerWebhook(fbWrap({ sender: { id: "PAGE" }, recipient: { id: "PSID1" }, timestamp: NOW.getTime(), message: { mid: "mid.ECHO1", is_echo: true, text: "ok", reply_to: { mid: "mid.IN1" } } })),
      );
      return { externalId: "mid.ECHO1" };
    });
    await sendReply(t.db, a.deps, { conversationId: fb, text: "ok", sender: "human", userId: user, replyToMessageId: fbIn });
    const rows = await t.db.select().from(schema.messages).where(eq(schema.messages.conversationId, fb));
    const ours = rows.filter((r) => r.direction === "outbound");
    expect(ours).toHaveLength(1);
    expect(ours[0]).toMatchObject({ externalId: "mid.ECHO1", replyToExternalId: "mid.IN1", sentByUserId: user });
  });

  it("sendImageReply quotes too", async () => {
    const a = adapter("wamid.IMG1");
    const dir = mkdtempSync(path.join(tmpdir(), "quoted-reply-"));
    const r = await sendImageReply(
      t.db,
      { ...a.deps, dir },
      { conversationId: wa, userId: user, file: { bytes: PNG, mimeType: "image/png", fileName: "a.png" }, caption: "দেখুন", replyToMessageId: waIn },
    );
    expect(r.ok).toBe(true);
    expect(a.sendImage).toHaveBeenCalledWith(expect.objectContaining({ replyToExternalId: "wamid.IN1" }));
    const [row] = await t.db.select().from(schema.messages).where(eq(schema.messages.externalId, "wamid.IMG1"));
    expect(row.replyToExternalId).toBe("wamid.IN1");
    rmSync(dir, { recursive: true, force: true });
  });

  it("getConversation links quotes by provider id, also to messages older than the loaded thread", async () => {
    const a = adapter("wamid.OUT3");
    await sendReply(t.db, a.deps, { conversationId: wa, text: "৫০০", sender: "human", userId: user, replyToMessageId: waIn });
    const detail = await getConversation(t.db, wa);
    const reply = detail!.messages.find((m) => m.externalId === "wamid.OUT3");
    expect(reply?.quotedId).toBe("wamid.IN1");
    // Loaded already, so not fetched again.
    expect(detail!.quotedOlder).toEqual([]);
  });

  it("a quote of a message outside the loaded thread is fetched (from this conversation only)", async () => {
    const [w] = await t.db.select().from(schema.channels).where(eq(schema.channels.type, "whatsapp"));
    // 200 newer messages push wamid.IN1 out of the loaded thread; the newest one quotes it.
    await t.db.insert(schema.messages).values(
      Array.from({ length: 200 }, (_, i) => ({
        conversationId: wa,
        channelId: w.id,
        direction: "inbound" as const,
        source: "api" as const,
        type: "text",
        body: `m${i}`,
        externalId: `wamid.F${i}`,
        sentAt: new Date(NOW.getTime() - 1000_000 + i * 1000),
        replyToExternalId: i === 199 ? "wamid.IN1" : i === 198 ? "mid.IN1" : null,
      })),
    );
    const detail = await getConversation(t.db, wa);
    expect(detail!.messages.some((m) => m.externalId === "wamid.IN1")).toBe(false);
    // mid.IN1 belongs to the Messenger conversation: never shown here.
    expect(detail!.quotedOlder).toEqual([{ externalId: "wamid.IN1", direction: "inbound", type: "text", body: "দাম কত?", deletedAt: null }]);
  });
});
