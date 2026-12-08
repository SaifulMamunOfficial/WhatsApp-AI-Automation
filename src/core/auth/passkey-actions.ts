"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { db } from "@/db";
import { requireUser } from "./dal";
import {
  CHALLENGE_TTL_MS,
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegistration,
  passkeyConfig,
  startPasskeyLogin,
  startPasskeyRegistration,
} from "./passkeys";
import { loginLimiter } from "./rate-limit";
import { createSession } from "./session";

// Server actions for passkey (fingerprint / face / PIN) sign-in. The challenge id travels in an
// httpOnly cookie, never in the page; sign-in failures count toward the same per-IP limit idea as
// password logins. Errors are language-neutral Bengali keys the UI translates with t().

const CHALLENGE_COOKIE = "webauthn_challenge";

async function setChallengeCookie(id: string) {
  (await cookies()).set(CHALLENGE_COOKIE, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
}

async function takeChallengeCookie(): Promise<string | undefined> {
  const jar = await cookies();
  const id = jar.get(CHALLENGE_COOKIE)?.value;
  jar.delete(CHALLENGE_COOKIE);
  return id;
}

async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export type PasskeyActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ---- sign-in (no session yet) ----

export async function passkeyLoginOptionsAction() {
  const { options, challengeId } = await startPasskeyLogin(db, passkeyConfig());
  await setChallengeCookie(challengeId);
  return options;
}

export async function passkeyLoginAction(response: AuthenticationResponseJSON): Promise<PasskeyActionResult> {
  const key = `passkey|${await clientIp()}`;
  if (loginLimiter.isBlocked(key)) return { ok: false, error: "অনেকবার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।" };
  const r = await finishPasskeyLogin(db, await takeChallengeCookie(), response, passkeyConfig());
  if (!r.ok) {
    loginLimiter.recordFailure(key);
    return r;
  }
  loginLimiter.reset(key);
  await createSession(r.userId);
  // The client navigates; a redirect() here would be swallowed by the fetch-style call.
  return { ok: true };
}

// ---- managing my own passkeys (signed in) ----

export async function passkeyRegisterOptionsAction(): Promise<PasskeyActionResult<{ options: PublicKeyCredentialCreationOptionsJSON }>> {
  const user = await requireUser();
  const r = await startPasskeyRegistration(db, user, passkeyConfig());
  if (!r.ok) return r;
  await setChallengeCookie(r.challengeId);
  return { ok: true, options: r.options };
}

export async function passkeyRegisterAction(response: RegistrationResponseJSON, name: string): Promise<PasskeyActionResult> {
  const user = await requireUser();
  const r = await finishPasskeyRegistration(db, user.id, await takeChallengeCookie(), response, String(name ?? ""), passkeyConfig());
  revalidatePath("/settings/profile");
  return r;
}

export async function deletePasskeyAction(id: string): Promise<PasskeyActionResult> {
  const user = await requireUser();
  const r = await deletePasskey(db, user.id, String(id ?? ""));
  revalidatePath("/settings/profile");
  return r;
}
