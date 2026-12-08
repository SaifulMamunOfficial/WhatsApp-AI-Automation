import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { parseWhatsAppWebhook } from "@/channels/whatsapp/parser";
import { parseMessengerWebhook } from "@/channels/messenger/parser";
import { ingestEvents } from "@/core/inbox/ingest";
import { getConversation } from "@/core/inbox/queries";
import { createTestDb } from "./helpers/test-db";

// A customer edits or deletes a message they sent: the original changes; no new message appears.
// Payload shapes from Meta's webhook reference (WhatsApp "edit" / "revoke", Messenger "message_edit").

const wa = (field: "messages" | "smb_message_echoes", key: "messages" | "message_echoes", message: Record<string, unknown>) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "1", changes: [{ field, value: { metadata: { phone_number_id: "PNID" }, [key]: [message] } }] }],
});
const text = (id: string, body: string, ts = "1700000000") => wa("messages", "messages", { from: "8801711000001", id, timestamp: ts, type: "text", text: { body } });
const edit = (id: string, original: string, message: Record<string, unknown>, ts = "1700000100") =>
  wa("messages", "messages", { from: "8801711000001", id, timestamp: ts, type: "edit", edit: { original_message_id: original, message } });
const revoke = (id: string, original: string, ts = "1700000200") =>
  wa("messages", "messages", { from: "8801711000001", id, timestamp: ts, type: "revoke", revoke: { original_message_id: original } });

describe("parsers: edits and deletions", () => {
  it("WhatsApp edit of a text and of a caption, and a revoke, become changes, not messages", () => {
    const t = parseWhatsAppWebhook(edit("wamid.E1", "wamid.A", { type: "text", text: { body: "নতুন লেখা" } }));
    expect(t.messages).toEqual([]);
    expect(t.changes).toEqual([{ channelType: "whatsapp", channelExternalId: "PNID", originalExternalId: "wamid.A", kind: "edit", text: "নতুন লেখা", timestamp: new Date(1700000100_000) }]);

    const c = parseWhatsAppWebhook(edit("wamid.E2", "wamid.B", { context: { id: "M0" }, type: "image", image: { caption: "Updated image caption", id: "1" } }));
    expect(c.changes?.[0]).toMatchObject({ originalExternalId: "wamid.B", kind: "edit", text: "Updated image caption" });

    const r = parseWhatsAppWebhook(revoke("wamid.R1", "wamid.A"));
    expect(r.messages).toEqual([]);
    expect(r.changes?.[0]).toMatchObject({ originalExternalId: "wamid.A", kind: "delete" });
  });

  it("WhatsApp: a malformed edit is dropped, never stored as a message", () => {
    for (const bad of [
      wa("messages", "messages", { from: "1", id: "x", timestamp: "1", type: "edit" }),
      wa("messages", "messages", { from: "1", id: "x", timestamp: "1", type: "edit", edit: { message: { type: "text", text: { body: "a" } } } }),
      wa("messages", "messages", { from: "1", id: "x", timestamp: "1", type: "revoke", revoke: {} }),
    ]) {
      const out = parseWhatsAppWebhook(bad);
      expect(out.messages).toEqual([]);
      expect(out.changes ?? []).toEqual([]);
    }
  });

  it("WhatsApp phone-app echo of an edit is a change too", () => {
    const out = parseWhatsAppWebhook(
      wa("smb_message_echoes", "message_echoes", { from: "PN", to: "8801711000001", id: "wamid.E9", timestamp: "1", type: "edit", edit: { original_message_id: "wamid.O", message: { type: "text", text: { body: "ঠিক" } } } }),
    );
    expect(out.messages).toEqual([]);
    expect(out.changes?.[0]).toMatchObject({ originalExternalId: "wamid.O", kind: "edit", text: "ঠিক" });
  });

  it("Messenger message_edit", () => {
    const out = parseMessengerWebhook({
      object: "page",
      entry: [{ id: "PAGE", time: 1, messaging: [{ sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1458668856463, message_edit: { mid: "mid.1", text: "fixed", num_edit: 1 } }] }],
    });
    expect(out.messages).toEqual([]);
    expect(out.changes).toEqual([{ channelType: "messenger", channelExternalId: "PAGE", originalExternalId: "mid.1", kind: "edit", text: "fixed", timestamp: new Date(1458668856463) }]);
  });
});

describe("ingest: applying edits and deletions", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => t.close());

  beforeEach(async () => {
    await t.db.delete(schema.contacts);
    await t.db.delete(schema.channels);
    await t.db.insert(schema.channels).values({ type: "whatsapp", name: "WA", externalId: "PNID", status: "active", isTest: true });
  });

  const row = async (externalId: string) => (await t.db.select().from(schema.messages).where(eq(schema.messages.externalId, externalId)))[0];

  it("an edit replaces the text in place: no new message, no unread, no bot trigger", async () => {
    await ingestEvents(t.db, parseWhatsAppWebhook(text("wamid.A", "ami saimumer founder k ceno?")));
    const [conv] = await t.db.select().from(schema.conversations);
    const res = await ingestEvents(t.db, parseWhatsAppWebhook(edit("wamid.E1", "wamid.A", { type: "text", text: { body: "tumi saimumer founder k ceno?" } })));
    expect(res).toMatchObject({ stored: 0, changesApplied: 1, newInbound: [] });
    expect(await t.db.select().from(schema.messages)).toHaveLength(1);
    expect(await row("wamid.A")).toMatchObject({ body: "tumi saimumer founder k ceno?", editedAt: new Date(1700000100_000), deletedAt: null });
    const [after] = await t.db.select().from(schema.conversations);
    expect(after.unreadCount).toBe(conv.unreadCount);
  });

  it("an edit arriving with its original in one batch is applied; an older or repeated edit never overwrites a newer one", async () => {
    const both = parseWhatsAppWebhook(text("wamid.A", "one"));
    both.changes = parseWhatsAppWebhook(edit("wamid.E2", "wamid.A", { type: "text", text: { body: "three" } }, "1700000300")).changes;
    await ingestEvents(t.db, both);
    const late = await ingestEvents(t.db, parseWhatsAppWebhook(edit("wamid.E1", "wamid.A", { type: "text", text: { body: "two" } }, "1700000200")));
    expect(late.changesApplied).toBe(0);
    expect((await row("wamid.A")).body).toBe("three");
  });

  it("a deletion marks the message deleted and keeps it; an edit for an unknown message is dropped", async () => {
    await ingestEvents(t.db, parseWhatsAppWebhook(text("wamid.A", "secret")));
    expect((await ingestEvents(t.db, parseWhatsAppWebhook(revoke("wamid.R1", "wamid.A")))).changesApplied).toBe(1);
    expect(await row("wamid.A")).toMatchObject({ body: "secret", deletedAt: new Date(1700000200_000) });
    expect((await ingestEvents(t.db, parseWhatsAppWebhook(revoke("wamid.R1", "wamid.A")))).changesApplied).toBe(0); // redelivery
    expect((await ingestEvents(t.db, parseWhatsAppWebhook(edit("wamid.E3", "wamid.NOPE", { type: "text", text: { body: "x" } })))).changesApplied).toBe(0);
    expect(await t.db.select().from(schema.messages)).toHaveLength(1);
  });

  it("the inbox reads the edited and deleted marks", async () => {
    await ingestEvents(t.db, parseWhatsAppWebhook(text("wamid.A", "a")));
    await ingestEvents(t.db, parseWhatsAppWebhook(edit("wamid.E1", "wamid.A", { type: "text", text: { body: "b" } })));
    const [conv] = await t.db.select().from(schema.conversations);
    const detail = await getConversation(t.db, conv.id);
    expect(detail!.messages[0]).toMatchObject({ body: "b", editedAt: new Date(1700000100_000), deletedAt: null });
  });
});
