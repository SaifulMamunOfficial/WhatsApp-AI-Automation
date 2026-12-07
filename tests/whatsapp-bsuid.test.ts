import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { ingestEvents } from "@/core/inbox/ingest";
import { requestPhoneNumber } from "@/core/inbox/request-number";
import { parseWhatsAppWebhook } from "@/channels/whatsapp/parser";
import { recipientFields } from "@/channels/whatsapp/recipient";
import { sendWhatsAppContactRequest, sendWhatsAppText } from "@/channels/whatsapp/sender";
import type { NormalizedMessage } from "@/channels/types";
import { encryptSecret } from "@/lib/crypto";
import { createTestDb } from "./helpers/test-db";

// WhatsApp users with a username can hide their number; Meta then identifies them by a
// business-scoped user id (BSUID). These tests cover sending to a BSUID, linking it to a known
// number, number/BSUID changes, and the "share your number" button.

const wrap = (messages: unknown[], contacts: unknown[] = []) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "WABA", changes: [{ field: "messages", value: { metadata: { phone_number_id: "PNID" }, contacts, messages } }] }],
});
const ok = (id = "wamid.OUT") => vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id }] }), { status: 200 }));

describe("addressing", () => {
  it("uses `to` for a phone number and `recipient` for a BSUID", () => {
    expect(recipientFields("8801711111111")).toEqual({ to: "8801711111111" });
    expect(recipientFields("BD.13491208655302741918")).toEqual({ recipient: "BD.13491208655302741918" });
  });

  it("sends text to a BSUID without a `to` field", async () => {
    const f = ok();
    await sendWhatsAppText({ channelExternalId: "PNID", accessToken: "T", to: "BD.123", text: "hi" }, { fetchImpl: f });
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.recipient).toBe("BD.123");
    expect(body).not.toHaveProperty("to");
  });

  it("sends the request_contact_info button", async () => {
    const f = ok();
    await sendWhatsAppContactRequest({ channelExternalId: "PNID", accessToken: "T", to: "BD.123", text: "share" }, { fetchImpl: f });
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      recipient: "BD.123",
      type: "interactive",
      interactive: { type: "request_contact_info", body: { text: "share" }, action: { name: "request_contact_info" } },
    });
  });
});

describe("parser", () => {
  it("keeps the BSUID next to the phone number", () => {
    const { messages } = parseWhatsAppWebhook(
      wrap([{ from: "8801711111111", from_user_id: "BD.1", id: "a", timestamp: "1", type: "text", text: { body: "hi" } }], [{ wa_id: "8801711111111", user_id: "BD.1", profile: { name: "R" } }]),
    );
    expect(messages[0]).toMatchObject({ contactExternalId: "8801711111111", contactBsuid: "BD.1", contactName: "R" });
  });

  it("turns user_changed_number into an identity change, not an inbox message", () => {
    const out = parseWhatsAppWebhook(
      wrap([{ from: "8801722222222", id: "s", timestamp: "1", type: "system", system: { type: "user_changed_number", body: "x", user_id: "BD.new", previous_user_id: "BD.old", wa_id: "8801722222222" } }]),
    );
    expect(out.messages).toHaveLength(0);
    expect(out.identityChanges).toEqual([{ channelType: "whatsapp", channelExternalId: "PNID", kind: "number_changed", previousBsuid: "BD.old", bsuid: "BD.new", phone: "8801722222222" }]);
  });

  it("reads a number shared with the contact-request button", () => {
    const out = parseWhatsAppWebhook(
      wrap([{ from_user_id: "BD.1", id: "c", timestamp: "1", type: "contacts", contacts: [{ origin: "contact_request", phones: [{ phone: "+880 1711-111111", wa_id: "8801711111111", type: "CELL" }] }] }]),
    );
    expect(out.identityChanges?.[0]).toMatchObject({ kind: "number_shared", previousBsuid: "BD.1", phone: "8801711111111" });
    expect(out.messages[0]).toMatchObject({ contactExternalId: "BD.1", type: "contacts", text: "+8801711111111" });
  });
});

describe("ingest + identities", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  let channelId: string;
  beforeAll(async () => {
    process.env.ENCRYPTION_KEY ??= "a".repeat(64);
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => t.close());
  beforeEach(async () => {
    await t.db.delete(schema.contacts);
    await t.db.delete(schema.channels);
    const [ch] = await t.db
      .insert(schema.channels)
      .values({ type: "whatsapp", name: "T", externalId: "PNID", isTest: true, status: "active", accessTokenEncrypted: encryptSecret("TOKEN") })
      .returning({ id: schema.channels.id });
    channelId = ch.id;
  });

  let n = 0;
  const msg = (over: Partial<NormalizedMessage>): NormalizedMessage => ({
    channelType: "whatsapp",
    channelExternalId: "PNID",
    externalId: `wamid.${++n}`,
    contactExternalId: "8801711111111",
    direction: "inbound",
    source: "api",
    type: "text",
    text: "hi",
    timestamp: new Date(),
    ...over,
  });
  const identities = () => t.db.select().from(schema.contactIdentities).where(eq(schema.contactIdentities.channelId, channelId));

  it("a later BSUID-only message lands in the same conversation as the phone one", async () => {
    await ingestEvents(t.db, { messages: [msg({ contactBsuid: "BD.1" })], statuses: [] });
    await ingestEvents(t.db, { messages: [msg({ contactExternalId: "BD.1", contactBsuid: "BD.1" })], statuses: [] });
    const ids = await identities();
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatchObject({ externalId: "8801711111111", bsuid: "BD.1" });
    expect(await t.db.select().from(schema.conversations)).toHaveLength(1);
  });

  it("a BSUID-only customer gets their phone number as address once it is known", async () => {
    await ingestEvents(t.db, { messages: [msg({ contactExternalId: "BD.2", contactBsuid: "BD.2" })], statuses: [] });
    expect((await identities())[0]).toMatchObject({ externalId: "BD.2", bsuid: "BD.2" });
    await ingestEvents(t.db, { messages: [msg({ contactExternalId: "8801733333333", contactBsuid: "BD.2" })], statuses: [] });
    const ids = await identities();
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatchObject({ externalId: "8801733333333", bsuid: "BD.2" });
  });

  it("a changed number moves the address off the old number", async () => {
    await ingestEvents(t.db, { messages: [msg({ contactBsuid: "BD.old" })], statuses: [] });
    await ingestEvents(t.db, {
      messages: [],
      statuses: [],
      identityChanges: [{ channelType: "whatsapp", channelExternalId: "PNID", kind: "number_changed", previousBsuid: "BD.old", bsuid: "BD.new", phone: "8801799999999" }],
    });
    expect((await identities())[0]).toMatchObject({ externalId: "8801799999999", bsuid: "BD.new" });
  });

  it("a changed number without a shared number falls back to the new BSUID", async () => {
    await ingestEvents(t.db, { messages: [msg({ contactBsuid: "BD.old" })], statuses: [] });
    await ingestEvents(t.db, {
      messages: [],
      statuses: [],
      identityChanges: [{ channelType: "whatsapp", channelExternalId: "PNID", kind: "bsuid_changed", previousBsuid: "BD.old", bsuid: "BD.new" }],
    });
    expect((await identities())[0]).toMatchObject({ externalId: "BD.new", bsuid: "BD.new" });
  });

  it("asks a BSUID-only customer for their number, and links it when they share it", async () => {
    await ingestEvents(t.db, { messages: [msg({ contactExternalId: "BD.3", contactBsuid: "BD.3" })], statuses: [] });
    const [conv] = await t.db.select().from(schema.conversations);
    const [user] = await t.db.insert(schema.users).values({ email: "a@x.test", name: "A", role: "admin", passwordHash: "x" }).returning({ id: schema.users.id });

    const send = vi.fn().mockResolvedValue({ externalId: "wamid.REQ" });
    const r = await requestPhoneNumber(t.db, { send }, { conversationId: conv.id, userId: user.id });
    expect(r.ok).toBe(true);
    expect(send.mock.calls[0][0]).toMatchObject({ to: "BD.3" });

    await ingestEvents(t.db, {
      messages: [msg({ contactExternalId: "BD.3", contactBsuid: "BD.3", type: "contacts", text: "+8801744444444" })],
      statuses: [],
      identityChanges: [{ channelType: "whatsapp", channelExternalId: "PNID", kind: "number_shared", previousBsuid: "BD.3", bsuid: "BD.3", phone: "8801744444444" }],
    });
    const ids = await identities();
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatchObject({ externalId: "8801744444444", bsuid: "BD.3" });
    expect(await t.db.select().from(schema.conversations)).toHaveLength(1);

    // Known number now: asking again is refused.
    const again = await requestPhoneNumber(t.db, { send }, { conversationId: conv.id, userId: user.id });
    expect(again).toMatchObject({ ok: false });
  });
});
