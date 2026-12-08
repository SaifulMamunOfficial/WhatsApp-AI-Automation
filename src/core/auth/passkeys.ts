import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, lt } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import * as schema from "@/db/schema";
import type { Db } from "@/core/inbox/ingest";

// Passkey (WebAuthn) sign-in: fingerprint, face or device PIN instead of a password.
// Pure database + WebAuthn logic, no cookies: passkey-actions.ts adds the cookie, rate limit and
// session. A passkey is only ever added by a person who is already signed in (with a password),
// and it can only sign that same person in.

export interface PasskeyConfig {
  rpID: string;
  origin: string;
  rpName: string;
}

export type PasskeyResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface PasskeySummary {
  id: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

const p = schema.passkeys;
const c = schema.authChallenges;
const fail = (error: string) => ({ ok: false as const, error });

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_PASSKEYS_PER_USER = 10;

/** Relying-party settings from APP_URL (the passkey is bound to this host). */
export function passkeyConfig(appUrl = process.env.APP_URL ?? "http://localhost:3000"): PasskeyConfig {
  const url = new URL(appUrl);
  return { rpID: url.hostname, origin: url.origin, rpName: "Saimum CRM" };
}

const hashId = (id: string) => createHash("sha256").update(id).digest("hex");

async function saveChallenge(db: Db, challenge: string, purpose: "register" | "login", userId: string | null, now: Date) {
  const id = randomBytes(32).toString("base64url");
  // Drop expired challenges while we are here; the table stays tiny.
  await db.delete(c).where(lt(c.expiresAt, now));
  await db.insert(c).values({ idHash: hashId(id), challenge, purpose, userId, expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS) });
  return id;
}

/** Returns the challenge and deletes it, so it can be used once only. */
async function consumeChallenge(db: Db, id: string | undefined, purpose: "register" | "login", userId: string | null, now: Date) {
  if (!id) return null;
  const [row] = await db
    .delete(c)
    .where(and(eq(c.idHash, hashId(id)), eq(c.purpose, purpose), gt(c.expiresAt, now)))
    .returning({ challenge: c.challenge, userId: c.userId });
  if (!row || row.userId !== userId) return null;
  return row.challenge;
}

const transportsOf = (s: string | null) => (s ? (s.split(",") as AuthenticatorTransportFuture[]) : undefined);

export async function listPasskeys(db: Db, userId: string): Promise<PasskeySummary[]> {
  return db
    .select({ id: p.id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt })
    .from(p)
    .where(eq(p.userId, userId))
    .orderBy(asc(p.createdAt));
}

// ---- registration (signed-in person adds this device) ----------------------------------------

export async function startPasskeyRegistration(
  db: Db,
  user: { id: string; email: string; name: string },
  cfg: PasskeyConfig,
  now = new Date(),
): Promise<PasskeyResult<{ options: PublicKeyCredentialCreationOptionsJSON; challengeId: string }>> {
  const existing = await db.select({ id: p.id, transports: p.transports }).from(p).where(eq(p.userId, user.id));
  if (existing.length >= MAX_PASSKEYS_PER_USER) return fail("সর্বোচ্চ ১০টি ডিভাইস যোগ করা যায়। আগে একটা সরান।");
  const options = await generateRegistrationOptions({
    rpName: cfg.rpName,
    rpID: cfg.rpID,
    userName: user.email,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    // Discoverable, so sign-in needs no email; user verification = fingerprint/face/PIN.
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: existing.map((e) => ({ id: e.id, transports: transportsOf(e.transports) })),
  });
  const challengeId = await saveChallenge(db, options.challenge, "register", user.id, now);
  return { ok: true, options, challengeId };
}

const nameSchema = z.string().trim().min(1).max(60);

export async function finishPasskeyRegistration(
  db: Db,
  userId: string,
  challengeId: string | undefined,
  response: RegistrationResponseJSON,
  name: string,
  cfg: PasskeyConfig,
  now = new Date(),
): Promise<PasskeyResult> {
  const label = nameSchema.safeParse(name);
  if (!label.success) return fail("ডিভাইসের নাম ১–৬০ অক্ষরের হতে হবে।");
  const challenge = await consumeChallenge(db, challengeId, "register", userId, now);
  if (!challenge) return fail("সময় শেষ হয়ে গেছে। আবার চেষ্টা করুন।");
  let verified;
  try {
    verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpID,
      requireUserVerification: true,
    });
  } catch {
    return fail("ডিভাইস যাচাই করা যায়নি। আবার চেষ্টা করুন।");
  }
  if (!verified.verified) return fail("ডিভাইস যাচাই করা যায়নি। আবার চেষ্টা করুন।");
  const { credential, credentialBackedUp } = verified.registrationInfo;
  const inserted = await db
    .insert(p)
    .values({
      id: credential.id,
      userId,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports?.join(",") || null,
      backedUp: credentialBackedUp,
      name: label.data,
    })
    .onConflictDoNothing()
    .returning({ id: p.id });
  if (!inserted.length) return fail("এই ডিভাইস আগেই যোগ করা আছে।");
  return { ok: true };
}

export async function deletePasskey(db: Db, userId: string, id: string): Promise<PasskeyResult> {
  const removed = await db.delete(p).where(and(eq(p.id, id), eq(p.userId, userId))).returning({ id: p.id });
  if (!removed.length) return fail("ডিভাইস পাওয়া যায়নি।");
  return { ok: true };
}

/** Removes every passkey of a person (admin password reset: the account may be compromised). */
export async function deleteAllPasskeys(db: Db, userId: string): Promise<void> {
  await db.delete(p).where(eq(p.userId, userId));
}

// ---- sign-in ----------------------------------------------------------------------------------

export async function startPasskeyLogin(
  db: Db,
  cfg: PasskeyConfig,
  now = new Date(),
): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
  // No allowCredentials: the device offers its own passkeys for this site, no email needed.
  const options = await generateAuthenticationOptions({ rpID: cfg.rpID, userVerification: "required" });
  const challengeId = await saveChallenge(db, options.challenge, "login", null, now);
  return { options, challengeId };
}

export async function finishPasskeyLogin(
  db: Db,
  challengeId: string | undefined,
  response: AuthenticationResponseJSON,
  cfg: PasskeyConfig,
  now = new Date(),
): Promise<PasskeyResult<{ userId: string }>> {
  const challenge = await consumeChallenge(db, challengeId, "login", null, now);
  if (!challenge) return fail("সময় শেষ হয়ে গেছে। আবার চেষ্টা করুন।");
  const id = typeof response?.id === "string" ? response.id : "";
  const [row] = await db
    .select({ passkey: p, active: schema.users.active })
    .from(p)
    .innerJoin(schema.users, eq(schema.users.id, p.userId))
    .where(eq(p.id, id))
    .limit(1);
  // Same message for an unknown device and a wrong signature: no hint which one failed.
  const denied = fail("এই ডিভাইস দিয়ে লগইন করা যায়নি।");
  if (!row || !row.active) return denied;
  let verified;
  try {
    verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpID,
      requireUserVerification: true,
      credential: {
        id: row.passkey.id,
        publicKey: new Uint8Array(Buffer.from(row.passkey.publicKey, "base64url")),
        counter: row.passkey.counter,
        transports: transportsOf(row.passkey.transports),
      },
    });
  } catch {
    return denied;
  }
  if (!verified.verified) return denied;
  await db
    .update(p)
    .set({ counter: verified.authenticationInfo.newCounter, backedUp: verified.authenticationInfo.credentialBackedUp, lastUsedAt: now })
    .where(eq(p.id, row.passkey.id));
  await db.update(schema.users).set({ lastLoginAt: now }).where(eq(schema.users.id, row.passkey.userId));
  return { ok: true, userId: row.passkey.userId };
}
