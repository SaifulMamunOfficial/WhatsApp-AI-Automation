import { mkdtemp, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { ingestEvents } from "@/core/inbox/ingest";
import { processNewInbound, type RunDeps } from "@/core/automation/run";
import { addKeywordRule, updateKeywordRule } from "@/core/automation/admin";
import { keywordConfig, type KeywordMedia } from "@/core/automation/config";
import { keywordFileProblem, MAX_KEYWORD_VIDEO_BYTES, storeKeywordFile } from "@/core/automation/keyword-media";
import { sendWhatsAppImage, sendWhatsAppText } from "@/channels/whatsapp/sender";
import { sendMessengerImage } from "@/channels/messenger/sender";
import type { NormalizedMessage } from "@/channels/types";
import { createTestDb } from "./helpers/test-db";

// A keyword reply can carry a picture or an MP4 video; the reply text goes as its caption
// (WhatsApp) or as a following text (Messenger).

let t: Awaited<ReturnType<typeof createTestDb>>;
let dir: string;
const NOW = new Date("2026-03-10T08:00:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0]);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = "a".repeat(64);
  dir = await mkdtemp(join(tmpdir(), "crm-kw-"));
  process.env.MEDIA_DIR = dir; // the bot reads the rule's file from MEDIA_DIR
  t = await createTestDb();
}, 60_000);
afterAll(async () => {
  await t.close();
  await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await t.db.delete(schema.automations);
  await t.db.delete(schema.contacts);
  await t.db.delete(schema.channels);
  await t.db.insert(schema.channels).values([
    { type: "whatsapp", name: "WA", externalId: "PNID", status: "active", accessTokenEncrypted: encryptSecret("TOK"), isTest: true, botEnabled: true },
    { type: "messenger", name: "FB", externalId: "PAGE", status: "active", accessTokenEncrypted: encryptSecret("TOK2"), isTest: true, botEnabled: true },
  ]);
});

async function ruleWith(media: KeywordMedia | undefined) {
  expect(await addKeywordRule(t.db, { keywordsCsv: "price, দাম", reply: "ফি ৫০০০ টাকা। বিস্তারিত: https://saimum.org", match: "contains", media })).toEqual({ ok: true });
}
async function stored(bytes = JPEG, mimeType = "image/jpeg", fileName = "fee.jpg") {
  const r = await storeKeywordFile({ bytes, mimeType, fileName }, dir);
  if (!r.ok) throw new Error(r.error);
  return r.media;
}

function setup() {
  const sendText = vi.fn(async () => ({ externalId: `t-${Math.random()}` }));
  const sendImage = vi.fn(async () => ({ externalId: `m-${Math.random()}` }));
  const deps: RunDeps = { send: { adapterFor: () => ({ sendText, sendImage }), now: () => NOW }, now: () => NOW, office: { tz: "Asia/Dhaka", open: "10:00", close: "22:00" } };
  const receive = async (over: Partial<NormalizedMessage> = {}) => {
    const m: NormalizedMessage = {
      channelType: "whatsapp",
      channelExternalId: "PNID",
      externalId: `in-${Math.random()}`,
      contactExternalId: "8801711111111",
      direction: "inbound",
      source: "api",
      type: "text",
      text: "price?",
      timestamp: new Date(NOW.getTime() - 60_000),
      ...over,
    };
    const r = await ingestEvents(t.db, { messages: [m], statuses: [] });
    await processNewInbound(t.db, deps, r.newInbound);
  };
  return { sendText, sendImage, receive };
}

describe("keyword reply with a picture or video", () => {
  it("WhatsApp: one picture message with the reply as caption; the bot stays on", async () => {
    await ruleWith(await stored());
    const s = setup();
    await s.receive();
    expect(s.sendText).not.toHaveBeenCalled();
    expect(s.sendImage).toHaveBeenCalledTimes(1);
    expect(s.sendImage.mock.calls[0]).toMatchObject([{ mimeType: "image/jpeg", caption: "ফি ৫০০০ টাকা। বিস্তারিত: https://saimum.org", to: "8801711111111", humanAgent: false }]);
    const [msg] = await t.db.select().from(schema.messages).where(eq(schema.messages.sentByBot, true));
    expect(msg).toMatchObject({ type: "image", status: "sent", direction: "outbound" });
    const [conv] = await t.db.select().from(schema.conversations);
    expect(conv.botPaused).toBe(false);
  });

  it("sends an MP4 as a video", async () => {
    await ruleWith(await stored(MP4, "video/mp4", "tour.mp4"));
    const s = setup();
    await s.receive();
    expect(s.sendImage.mock.calls[0]).toMatchObject([{ mimeType: "video/mp4" }]);
    const [msg] = await t.db.select().from(schema.messages).where(eq(schema.messages.sentByBot, true));
    expect(msg.type).toBe("video");
  });

  it("Messenger: the picture, then the text as its own message", async () => {
    await ruleWith(await stored());
    const s = setup();
    await s.receive({ channelType: "messenger", channelExternalId: "PAGE", contactExternalId: "PSID1" });
    expect(s.sendImage).toHaveBeenCalledTimes(1);
    expect(s.sendImage.mock.calls[0]).toMatchObject([{ caption: undefined }]);
    expect(s.sendText).toHaveBeenCalledTimes(1);
    expect(s.sendText.mock.calls[0]).toMatchObject([{ text: "ফি ৫০০০ টাকা। বিস্তারিত: https://saimum.org" }]);
  });

  it("answers with the text alone when the file is gone", async () => {
    const media = await stored();
    await ruleWith(media);
    await unlink(join(dir, media.storageKey));
    const s = setup();
    await s.receive();
    expect(s.sendImage).not.toHaveBeenCalled();
    expect(s.sendText).toHaveBeenCalledTimes(1);
  });
});

describe("admin: attaching and editing", () => {
  it("checks type, size and content", () => {
    expect(keywordFileProblem({ bytes: JPEG, mimeType: "image/jpeg", fileName: "a.jpg" })).toBeNull();
    expect(keywordFileProblem({ bytes: MP4, mimeType: "video/mp4", fileName: "a.mp4" })).toBeNull();
    expect(keywordFileProblem({ bytes: JPEG, mimeType: "image/gif", fileName: "a.gif" })).not.toBeNull();
    expect(keywordFileProblem({ bytes: JPEG, mimeType: "video/mp4", fileName: "a.mp4" })).not.toBeNull(); // not really an MP4
    const big = new Uint8Array(MAX_KEYWORD_VIDEO_BYTES + 1);
    big.set(MP4);
    expect(keywordFileProblem({ bytes: big, mimeType: "video/mp4", fileName: "a.mp4" })).not.toBeNull();
  });

  it("edits text and keywords, keeps the file unless replaced or removed", async () => {
    const media = await stored();
    await ruleWith(media);
    const [row] = await t.db.select().from(schema.automations);
    const cfg = async () => keywordConfig.parse((await t.db.select().from(schema.automations))[0].config);

    expect(await updateKeywordRule(t.db, row.id, { keywordsCsv: "fee", reply: "নতুন উত্তর", match: "exact" })).toEqual({ ok: true });
    expect(await cfg()).toMatchObject({ keywords: ["fee"], reply: "নতুন উত্তর", match: "exact", media });

    const video = await stored(MP4, "video/mp4", "v.mp4");
    await updateKeywordRule(t.db, row.id, { keywordsCsv: "fee", reply: "নতুন উত্তর", match: "exact", media: video });
    expect((await cfg()).media).toEqual(video);

    await updateKeywordRule(t.db, row.id, { keywordsCsv: "fee", reply: "নতুন উত্তর", match: "exact", media: null });
    expect((await cfg()).media).toBeUndefined();

    expect((await updateKeywordRule(t.db, row.id, { keywordsCsv: " ", reply: "x", match: "exact" })).ok).toBe(false);
  });
});

describe("senders", () => {
  it("WhatsApp: a video upload becomes a video message", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "MEDIA1" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: "wamid.V" }] }), { status: 200 }));
    await sendWhatsAppImage({ channelExternalId: "PNID", accessToken: "T", to: "8801711111111", bytes: MP4, mimeType: "video/mp4", fileName: "v.mp4", caption: "c" }, { fetchImpl: f });
    expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({ type: "video", video: { id: "MEDIA1", caption: "c" } });
  });

  it("Messenger: a video attachment", async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message_id: "mid.V" }), { status: 200 }));
    await sendMessengerImage({ channelExternalId: "PAGE", accessToken: "T", to: "PSID1", bytes: MP4, mimeType: "video/mp4", fileName: "v.mp4" }, { fetchImpl: f });
    const form = f.mock.calls[0][1].body as FormData;
    expect(JSON.parse(String(form.get("message")))).toEqual({ attachment: { type: "video", payload: { is_reusable: true } } });
  });

  it("WhatsApp text: link preview only when there is a link", async () => {
    const ok = () => new Response(JSON.stringify({ messages: [{ id: "x" }] }), { status: 200 });
    const f = vi.fn().mockImplementation(async () => ok());
    await sendWhatsAppText({ channelExternalId: "P", accessToken: "T", to: "8801711111111", text: "দেখুন https://saimum.org" }, { fetchImpl: f });
    await sendWhatsAppText({ channelExternalId: "P", accessToken: "T", to: "8801711111111", text: "শুধু লেখা" }, { fetchImpl: f });
    expect(JSON.parse(f.mock.calls[0][1].body).text.preview_url).toBe(true);
    expect(JSON.parse(f.mock.calls[1][1].body).text.preview_url).toBe(false);
  });
});
