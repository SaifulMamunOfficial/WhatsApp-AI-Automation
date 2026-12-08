import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { ingestEvents } from "@/core/inbox/ingest";
import { processNewInbound, type RunDeps } from "@/core/automation/run";
import { saveAiSettings } from "@/core/ai/admin";
import { buildSystemPrompt, UNSEEN_MESSAGE_FOR_AI } from "@/core/ai/answer";
import type { AiProvider } from "@/core/ai/providers";
import { parseWhatsAppWebhook } from "@/channels/whatsapp/parser";
import { getConversation } from "@/core/inbox/queries";
import { unsupportedInfo, unsupportedLabel } from "@/core/inbox/unsupported";
import { createTestDb } from "./helpers/test-db";

// WhatsApp delivers some customer messages without content ("unsupported"), e.g. a customer's first
// message to a Coexistence number (code 131060). Staff see why; the AI knows something was sent.
// Payload shape from Meta's webhook reference ("unsupported").

const unsupported = (id: string, code: number, kind: string | null, ts: number) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "1",
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: "PNID" },
            contacts: [{ wa_id: "8801711111111", profile: { name: "Rahim" } }],
            messages: [
              {
                from: "8801711111111",
                id,
                timestamp: String(Math.floor(ts / 1000)),
                type: "unsupported",
                errors: [{ code, title: "This message is currently unavailable.", message: "x", error_data: { details: "y" } }],
                ...(kind ? { unsupported: { type: kind } } : {}),
              },
            ],
          },
        },
      ],
    },
  ],
});

describe("unsupported message labels", () => {
  it("reads code and kind from the raw message, safely", () => {
    expect(unsupportedInfo({ errors: [{ code: 131060 }] })).toEqual({ code: 131060, kind: null });
    expect(unsupportedInfo({ errors: [{ code: "131051" }], unsupported: { type: "poll_creation" } })).toEqual({ code: 131051, kind: "poll_creation" });
    expect(unsupportedInfo(null)).toEqual({ code: null, kind: null });
    expect(unsupportedInfo({ errors: "x", unsupported: { type: "<script>" } })).toEqual({ code: null, kind: null });
  });

  it("explains a missing first message, an unsupported kind, and falls back", () => {
    expect(unsupportedLabel({ code: 131060, kind: null }).text).toContain("প্রথম মেসেজ");
    expect(unsupportedLabel({ code: 131051, kind: "poll_creation" })).toMatchObject({ kind: "poll_creation" });
    expect(unsupportedLabel({ code: null, kind: null }).text).toBe("অসমর্থিত মেসেজ");
  });
});

describe("the greeting rule", () => {
  it("tells the model not to greet or introduce itself again, and what the unseen-message note means", () => {
    const p = buildSystemPrompt([{ id: "1", title: "t", content: "c" }], "মরুঝড়");
    expect(p).toContain("আবার সালাম, পরিচয় বা স্বাগতম দেবে না");
    expect(p).toContain("WhatsApp তার লেখা আমাদের পাঠায়নি");
    expect(p).toContain('"বুঝতে পারিনি" বলবে না');
  });
});

describe("AI history and inbox with an unsupported first message", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  const NOW = new Date("2026-03-10T08:00:00Z"); // 14:00 Dhaka, office hours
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
    await t.db.insert(schema.knowledgeBase).values({ title: "পরিচিতি", content: "সাইমুম শিল্পীগোষ্ঠী একটি সাংস্কৃতিক সংগঠন।" });
    await saveAiSettings(t.db, { enabled: true, handoffText: "প্রতিনিধি উত্তর দেবেন।", maxRepliesPerHour: 5 });
  });

  it("the model sees a note for the unseen message; retrieval does not use it", async () => {
    const complete = vi.fn(async () => '{"answer":"দুঃখিত, আপনার আগের মেসেজটি আমাদের কাছে পৌঁছায়নি। আবার লিখবেন?","handoff":false,"reason":"unseen"}');
    const ai: AiProvider = { name: "anthropic", complete };
    const send = vi.fn(async () => ({ externalId: `bot-${Math.random()}` }));
    const deps: RunDeps = { send: { adapterFor: () => ({ sendText: send }), now: () => NOW }, now: () => NOW, office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" }, ai, humanWaitMinutes: 0 };

    // The salam arrives without its text; no AI call for it (AI answers text only).
    const first = await ingestEvents(t.db, parseWhatsAppWebhook(unsupported("wamid.U1", 131060, null, NOW.getTime() - 120_000)));
    await processNewInbound(t.db, deps, first.newInbound, vi.fn());
    expect(complete).not.toHaveBeenCalled();

    const second = await ingestEvents(t.db, {
      messages: [{ channelType: "whatsapp", channelExternalId: "PNID", externalId: "wamid.T1", contactExternalId: "8801711111111", direction: "inbound", source: "api", type: "text", text: "কই কিছু কয় না", timestamp: new Date(NOW.getTime() - 60_000) }],
      statuses: [],
    });
    await processNewInbound(t.db, deps, second.newInbound, vi.fn());
    expect(complete).toHaveBeenCalledTimes(1);
    const { turns } = (complete.mock.calls[0] as unknown as [{ turns: { role: string; content: string }[] }])[0];
    expect(turns).toEqual([{ role: "user", content: `${UNSEEN_MESSAGE_FOR_AI}\nকই কিছু কয় না` }]);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("পৌঁছায়নি") }));

    // The inbox gets Meta's code for the label.
    const [conv] = await t.db.select().from(schema.conversations);
    const detail = await getConversation(t.db, conv.id);
    expect(detail!.messages.find((m) => m.externalId === "wamid.U1")).toMatchObject({ type: "unsupported", unsupportedCode: "131060", unsupportedKind: null });
  });
});
