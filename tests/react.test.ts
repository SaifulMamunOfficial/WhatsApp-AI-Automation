import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { reactToMessage } from "@/core/inbox/react";
import { sendWhatsAppReaction } from "@/channels/whatsapp/sender";
import { createTestDb } from "./helpers/test-db";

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
let inbound: string;
let fbMsg: string;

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
  const mk = async (channelId: string, ext: string, lastAt: Date) => {
    const [i] = await t.db.insert(schema.contactIdentities).values({ contactId: c.id, channelId, externalId: ext }).returning();
    const [cv] = await t.db
      .insert(schema.conversations)
      .values({ channelId, contactId: c.id, identityId: i.id, lastCustomerMessageAt: lastAt, lastMessagePreview: "hello", unreadCount: 2 })
      .returning();
    return cv.id;
  };
  wa = await mk(w.id, "8801711000001", new Date(NOW.getTime() - 3600_000));
  fb = await mk(m.id, "PSID1", new Date(NOW.getTime() - 3600_000));
  [{ id: user }] = await t.db.insert(schema.users).values({ email: "a@x.org", name: "A", passwordHash: "x", role: "agent" }).returning({ id: schema.users.id });
  [{ id: inbound }] = await t.db
    .insert(schema.messages)
    .values({ conversationId: wa, channelId: w.id, direction: "inbound", source: "api", type: "text", body: "hello", externalId: "wamid.IN1", status: "delivered", sentAt: new Date(NOW.getTime() - 3600_000) })
    .returning({ id: schema.messages.id });
  [{ id: fbMsg }] = await t.db
    .insert(schema.messages)
    .values({ conversationId: fb, channelId: m.id, direction: "inbound", source: "api", type: "text", body: "hi", externalId: "mid.1", status: "delivered", sentAt: new Date(NOW.getTime() - 3600_000) })
    .returning({ id: schema.messages.id });
});

const okSend = () => vi.fn(async () => ({ externalId: `wamid.R${Math.random()}` }));

describe("reactToMessage", () => {
  it("sends the reaction to the message's WhatsApp id and stores it as a reaction row only", async () => {
    const send = okSend();
    const r = await reactToMessage(t.db, { send, now: () => NOW }, { conversationId: wa, messageId: inbound, userId: user, emoji: "👍" });
    expect(r).toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "8801711000001", messageId: "wamid.IN1", emoji: "👍", accessToken: "TOKEN-1" }));
    const rows = await t.db.select().from(schema.messages).where(eq(schema.messages.type, "reaction"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ direction: "outbound", body: "👍", sentByUserId: user, raw: { reaction: { message_id: "wamid.IN1", emoji: "👍" } } });
    // The conversation is untouched: preview, unread, reply clock and bot pause stay as they were.
    const [conv] = await t.db.select().from(schema.conversations).where(eq(schema.conversations.id, wa));
    expect(conv).toMatchObject({ lastMessagePreview: "hello", unreadCount: 2, lastOutboundMessageAt: null, botPaused: false });
  });

  it("an empty emoji removes our reaction; emoji with skin tones and joiners are accepted", async () => {
    for (const emoji of ["", "👍🏽", "❤️", "👨‍👩‍👧"]) {
      expect(await reactToMessage(t.db, { send: okSend(), now: () => NOW }, { conversationId: wa, messageId: inbound, userId: user, emoji })).toEqual({ ok: true });
    }
  });

  it("refuses text, Messenger, a closed window, unknown messages and Meta errors (storing nothing)", async () => {
    const send = okSend();
    const base = { conversationId: wa, messageId: inbound, userId: user };
    expect(await reactToMessage(t.db, { send, now: () => NOW }, { ...base, emoji: "ok" })).toMatchObject({ ok: false });
    expect(await reactToMessage(t.db, { send, now: () => NOW }, { conversationId: fb, messageId: fbMsg, userId: user, emoji: "👍" })).toMatchObject({ ok: false });
    expect(await reactToMessage(t.db, { send, now: () => new Date(NOW.getTime() + 2 * 86400_000) }, { ...base, emoji: "👍" })).toMatchObject({ ok: false });
    expect(await reactToMessage(t.db, { send, now: () => NOW }, { ...base, messageId: fbMsg, emoji: "👍" })).toMatchObject({ ok: false }); // another conversation's message
    expect(send).not.toHaveBeenCalled();
    const failing = vi.fn(async () => {
      throw new Error("Meta said no");
    });
    expect(await reactToMessage(t.db, { send: failing, now: () => NOW }, { ...base, emoji: "👍" })).toEqual({ ok: false, error: "Meta said no" });
    expect(await t.db.select().from(schema.messages).where(eq(schema.messages.type, "reaction"))).toHaveLength(0);
  });
});

describe("sendWhatsAppReaction", () => {
  it("posts a reaction message pointing at the target id", async () => {
    let body: unknown;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      body = JSON.parse(init!.body as string);
      return new Response(JSON.stringify({ messages: [{ id: "wamid.R1" }] }), { status: 200 });
    });
    const r = await sendWhatsAppReaction(
      { channelExternalId: "PNID", accessToken: "TOK", to: "8801711000001", messageId: "wamid.IN1", emoji: "❤️" },
      { fetchImpl: fetchImpl as unknown as typeof fetch, graphVersion: "v99.0" },
    );
    expect(r).toEqual({ externalId: "wamid.R1" });
    expect(body).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "8801711000001", type: "reaction", reaction: { message_id: "wamid.IN1", emoji: "❤️" } });
  });
});
