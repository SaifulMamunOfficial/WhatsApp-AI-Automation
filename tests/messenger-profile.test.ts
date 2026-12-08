import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { fetchMessengerProfile, MessengerProfileError } from "@/channels/messenger/profile";
import { identitiesDueProfile, PROFILE_REFRESH_MS, refreshMessengerProfile } from "@/core/contacts/profile";
import { readMedia } from "@/core/media/storage";
import { createTestDb } from "./helpers/test-db";

let t: Awaited<ReturnType<typeof createTestDb>>;
let dir: string;
beforeAll(async () => {
  process.env.ENCRYPTION_KEY = "e".repeat(64);
  t = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "crm-avatar-"));
}, 60_000);
afterAll(async () => {
  await t.close();
  await rm(dir, { recursive: true, force: true });
});

const NOW = new Date("2026-03-10T08:00:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const PIC = "https://platform-lookaside.fbsbx.com/platform/profilepic/?psid=PSID1";
let fbIdentity: string;
let fbConv: string;
let waConv: string;
let contact: string;

beforeEach(async () => {
  await t.db.delete(schema.contacts);
  await t.db.delete(schema.channels);
  const [w, m] = await t.db
    .insert(schema.channels)
    .values([
      { type: "whatsapp", name: "WA", externalId: "PNID", status: "active", isTest: true, accessTokenEncrypted: encryptSecret("TOKEN-1") },
      { type: "messenger", name: "FB", externalId: "PAGE", status: "active", isTest: true, accessTokenEncrypted: encryptSecret("PAGE-TOKEN") },
    ])
    .returning();
  const [c] = await t.db.insert(schema.contacts).values({}).returning();
  contact = c.id;
  const [fi] = await t.db.insert(schema.contactIdentities).values({ contactId: c.id, channelId: m.id, externalId: "PSID1" }).returning();
  const [wi] = await t.db.insert(schema.contactIdentities).values({ contactId: c.id, channelId: w.id, externalId: "8801711000001" }).returning();
  fbIdentity = fi.id;
  [{ id: fbConv }] = await t.db.insert(schema.conversations).values({ channelId: m.id, contactId: c.id, identityId: fi.id }).returning();
  [{ id: waConv }] = await t.db.insert(schema.conversations).values({ channelId: w.id, contactId: c.id, identityId: wi.id }).returning();
});

const picFetch = () => vi.fn(async () => new Response(JPEG, { status: 200, headers: { "Content-Type": "image/jpeg" } }));
const deps = (over: Parameters<typeof refreshMessengerProfile>[1] = {}) => ({
  fetchProfile: vi.fn(async () => ({ name: "Karim Uddin", pictureUrl: PIC })),
  fetchImpl: picFetch() as unknown as typeof fetch,
  dir,
  now: () => NOW,
  ...over,
});

describe("refreshMessengerProfile", () => {
  it("stores the name (contact and identity) and our own copy of the picture, using the Page token", async () => {
    const d = deps();
    expect(await refreshMessengerProfile(t.db, d, fbIdentity)).toBe("updated");
    expect(d.fetchProfile).toHaveBeenCalledWith({ psid: "PSID1", accessToken: "PAGE-TOKEN" });
    const [i] = await t.db.select().from(schema.contactIdentities).where(eq(schema.contactIdentities.id, fbIdentity));
    expect(i.displayName).toBe("Karim Uddin");
    expect(i.profileFetchedAt).toEqual(NOW);
    expect(Buffer.from((await readMedia(i.avatarKey!, dir))!)).toEqual(Buffer.from(JPEG));
    const [c] = await t.db.select().from(schema.contacts).where(eq(schema.contacts.id, contact));
    expect(c.name).toBe("Karim Uddin");
  });

  it("never overwrites a name staff gave, and asks at most once a week", async () => {
    await t.db.update(schema.contacts).set({ name: "করিম ভাই" }).where(eq(schema.contacts.id, contact));
    const d = deps();
    await refreshMessengerProfile(t.db, d, fbIdentity);
    const [c] = await t.db.select().from(schema.contacts).where(eq(schema.contacts.id, contact));
    expect(c.name).toBe("করিম ভাই");
    expect(await refreshMessengerProfile(t.db, d, fbIdentity)).toBe("skipped");
    expect(await refreshMessengerProfile(t.db, { ...d, now: () => new Date(NOW.getTime() + PROFILE_REFRESH_MS + 1) }, fbIdentity)).toBe("updated");
    expect(d.fetchProfile).toHaveBeenCalledTimes(2);
  });

  it("Meta refusing (e.g. no permission) is remembered for a week; a network error is retried", async () => {
    const refused = deps({ fetchProfile: vi.fn(async () => Promise.reject(new MessengerProfileError("(#230) Requires pages_messaging permission", 400))) });
    expect(await refreshMessengerProfile(t.db, refused, fbIdentity)).toBe("failed");
    expect(await identitiesDueProfile(t.db, [fbConv], NOW)).toEqual([]);

    await t.db.update(schema.contactIdentities).set({ profileFetchedAt: null }).where(eq(schema.contactIdentities.id, fbIdentity));
    const offline = deps({ fetchProfile: vi.fn(async () => Promise.reject(new TypeError("fetch failed"))) });
    await expect(refreshMessengerProfile(t.db, offline, fbIdentity)).rejects.toThrow("fetch failed");
    expect(await identitiesDueProfile(t.db, [fbConv], NOW)).toEqual([fbIdentity]); // claim released
  });

  it("keeps the name but no picture when the picture is not an image or not on Facebook's hosts", async () => {
    const html = deps({ fetchImpl: vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch });
    expect(await refreshMessengerProfile(t.db, html, fbIdentity)).toBe("updated");
    let [i] = await t.db.select().from(schema.contactIdentities).where(eq(schema.contactIdentities.id, fbIdentity));
    expect(i).toMatchObject({ displayName: "Karim Uddin", avatarKey: null });

    await t.db.update(schema.contactIdentities).set({ profileFetchedAt: null }).where(eq(schema.contactIdentities.id, fbIdentity));
    const elsewhere = deps({ fetchProfile: vi.fn(async () => ({ name: null, pictureUrl: "https://evil.example/p.jpg" })) });
    await refreshMessengerProfile(t.db, elsewhere, fbIdentity);
    expect(elsewhere.fetchImpl).not.toHaveBeenCalled();
    [i] = await t.db.select().from(schema.contactIdentities).where(eq(schema.contactIdentities.id, fbIdentity));
    expect(i.avatarKey).toBeNull();
  });

  it("only Messenger identities are due (WhatsApp has no profile API)", async () => {
    expect(await identitiesDueProfile(t.db, [fbConv, waConv], NOW)).toEqual([fbIdentity]);
  });
});

describe("fetchMessengerProfile", () => {
  it("asks Graph for name and picture with the token in the header, not the URL", async () => {
    let url = "";
    let auth = "";
    const fetchImpl = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
      url = String(u);
      auth = (init!.headers as Record<string, string>).Authorization;
      return new Response(JSON.stringify({ first_name: "Karim", last_name: "Uddin", profile_pic: PIC }), { status: 200 });
    });
    const p = await fetchMessengerProfile({ psid: "PSID1", accessToken: "TOK" }, { fetchImpl: fetchImpl as unknown as typeof fetch, graphVersion: "v99.0" });
    expect(p).toEqual({ name: "Karim Uddin", pictureUrl: PIC });
    expect(url).toBe("https://graph.facebook.com/v99.0/PSID1?fields=first_name,last_name,name,profile_pic");
    expect(auth).toBe("Bearer TOK");
  });

  it("reports Meta's error with its HTTP status", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 400 }));
    await expect(fetchMessengerProfile({ psid: "X", accessToken: "T" }, { fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toMatchObject({ message: "nope", status: 400 });
  });
});
