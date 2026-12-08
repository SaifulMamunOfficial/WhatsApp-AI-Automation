import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { fetchMessengerProfile, type MessengerProfile } from "@/channels/messenger/profile";
import { looksLike } from "@/core/media/download";
import { saveMedia } from "@/core/media/storage";
import type { Db } from "@/core/inbox/ingest";

// Messenger customers arrive with only an id (PSID): no name, no picture. After their message we
// ask Facebook once for both (a queued job, never in the webhook), keep our own copy of the picture
// (Facebook's link expires), and ask again at most once a week. WhatsApp has no such API.

export const PROFILE_REFRESH_MS = 7 * 24 * 3600_000;
const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

export interface ProfileDeps {
  fetchProfile?: (input: { psid: string; accessToken: string }) => Promise<MessengerProfile>;
  fetchImpl?: typeof fetch;
  dir?: string;
  now?: () => Date;
}

/** Identities among these conversations that are due a profile lookup (Messenger, never or long ago). */
export async function identitiesDueProfile(db: Db, conversationIds: string[], now = new Date()): Promise<string[]> {
  if (conversationIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ id: schema.contactIdentities.id })
    .from(schema.conversations)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.conversations.channelId))
    .innerJoin(schema.contactIdentities, eq(schema.contactIdentities.id, schema.conversations.identityId))
    .where(
      and(
        inArray(schema.conversations.id, conversationIds),
        eq(schema.channels.type, "messenger"),
        or(isNull(schema.contactIdentities.profileFetchedAt), lt(schema.contactIdentities.profileFetchedAt, new Date(now.getTime() - PROFILE_REFRESH_MS))),
      ),
    );
  return rows.map((r) => r.id);
}

export type ProfileResult = "updated" | "skipped" | "failed";

/**
 * Looks up one Messenger person's name and picture and stores them. Fills the name only where none
 * is set (a name staff typed is never overwritten). A refusal from Meta (e.g. missing permission)
 * is remembered as "asked" so it is not repeated for a week; only network trouble throws (retry).
 */
export async function refreshMessengerProfile(db: Db, deps: ProfileDeps, identityId: string): Promise<ProfileResult> {
  const now = deps.now?.() ?? new Date();
  const [row] = await db
    .select({ identity: schema.contactIdentities, channel: schema.channels, contactName: schema.contacts.name })
    .from(schema.contactIdentities)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.contactIdentities.channelId))
    .innerJoin(schema.contacts, eq(schema.contacts.id, schema.contactIdentities.contactId))
    .where(eq(schema.contactIdentities.id, identityId))
    .limit(1);
  if (!row || row.channel.type !== "messenger" || !row.channel.accessTokenEncrypted) return "skipped";
  const { identity } = row;
  if (identity.profileFetchedAt && now.getTime() - identity.profileFetchedAt.getTime() < PROFILE_REFRESH_MS) return "skipped";

  // Claim it first: two jobs for the same person do the lookup once.
  const claimed = await db
    .update(schema.contactIdentities)
    .set({ profileFetchedAt: now })
    .where(
      and(
        eq(schema.contactIdentities.id, identityId),
        identity.profileFetchedAt ? eq(schema.contactIdentities.profileFetchedAt, identity.profileFetchedAt) : isNull(schema.contactIdentities.profileFetchedAt),
      ),
    )
    .returning({ id: schema.contactIdentities.id });
  if (claimed.length === 0) return "skipped";

  let profile: MessengerProfile;
  try {
    profile = await (deps.fetchProfile ?? ((i) => fetchMessengerProfile(i, { fetchImpl: deps.fetchImpl })))({
      psid: identity.externalId,
      accessToken: decryptSecret(row.channel.accessTokenEncrypted),
    });
  } catch (err) {
    // Meta answered "no": keep the claim (try again in a week). No answer at all: let the queue retry.
    if (err instanceof Error && "status" in err && typeof err.status === "number" && err.status >= 400 && err.status < 500) return "failed";
    await db.update(schema.contactIdentities).set({ profileFetchedAt: identity.profileFetchedAt }).where(eq(schema.contactIdentities.id, identityId));
    throw err;
  }

  const avatarKey = profile.pictureUrl ? await downloadPicture(profile.pictureUrl, deps).catch(() => null) : null;
  const found = { ...(profile.name ? { displayName: profile.name } : {}), ...(avatarKey ? { avatarKey } : {}) };
  if (Object.keys(found).length > 0) await db.update(schema.contactIdentities).set(found).where(eq(schema.contactIdentities.id, identityId));
  if (profile.name) {
    await db
      .update(schema.contacts)
      .set({ name: profile.name })
      .where(and(eq(schema.contacts.id, identity.contactId), or(isNull(schema.contacts.name), eq(schema.contacts.name, ""), eq(schema.contacts.name, sql`${identity.externalId}`))));
  }
  return "updated";
}

/** Downloads the picture (JPEG/PNG/WebP only, checked by content) and keeps our copy. */
async function downloadPicture(url: string, deps: ProfileDeps): Promise<string | null> {
  // Only Facebook's own picture hosts: never fetch an arbitrary address from a response.
  const host = new URL(url).hostname;
  if (!/(^|\.)(fbcdn\.net|fbsbx\.com|facebook\.com)$/.test(host)) return null;
  const res = await (deps.fetchImpl ?? fetch)(url, { signal: AbortSignal.timeout(15_000), redirect: "follow" });
  if (!res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PICTURE_BYTES) return null;
  const type = (["image/jpeg", "image/png", "image/webp"] as const).find((m) => looksLike(m, bytes));
  if (!type) return null;
  return saveMedia(bytes, { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type], deps.dir);
}
