import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import {
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegistration,
  listPasskeys,
  passkeyConfig,
  startPasskeyLogin,
  startPasskeyRegistration,
} from "@/core/auth/passkeys";
import { resetMemberPassword } from "@/core/auth/team";
import { hashPassword } from "@/lib/password";
import { createTestDb } from "./helpers/test-db";

// A software authenticator (ES256, "none" attestation) so the full WebAuthn ceremony, including
// signature checks, runs for real in the tests.

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");

function cborHead(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}
type Cbor = number | string | Buffer | Map<number | string, Cbor>;
function cbor(v: Cbor): Buffer {
  if (typeof v === "number") return v >= 0 ? cborHead(0, v) : cborHead(1, -1 - v);
  if (typeof v === "string") {
    const s = Buffer.from(v, "utf8");
    return Buffer.concat([cborHead(3, s.length), s]);
  }
  if (Buffer.isBuffer(v)) return Buffer.concat([cborHead(2, v.length), v]);
  const parts = [cborHead(5, v.size)];
  for (const [k, val] of v) parts.push(cbor(k), cbor(val));
  return Buffer.concat(parts);
}

class SoftAuthenticator {
  readonly credId = randomBytes(16);
  readonly key: { privateKey: KeyObject; publicKey: KeyObject } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  counter = 0;
  constructor(private origin: string, private rpID: string) {}

  private authData(flags: number, withCred: boolean) {
    const rpHash = createHash("sha256").update(this.rpID).digest();
    const count = Buffer.alloc(4);
    count.writeUInt32BE(this.counter);
    const head = Buffer.concat([rpHash, Buffer.from([flags]), count]);
    if (!withCred) return head;
    const jwk = this.key.publicKey.export({ format: "jwk" });
    const cose = cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, "base64url")],
        [-3, Buffer.from(jwk.y!, "base64url")],
      ]),
    );
    const len = Buffer.alloc(2);
    len.writeUInt16BE(this.credId.length);
    return Buffer.concat([head, Buffer.alloc(16), len, this.credId, cose]);
  }

  register(challenge: string) {
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge, origin: this.origin, crossOrigin: false }));
    const att = cbor(new Map<string, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", this.authData(0x45, true)]]));
    const id = b64u(this.credId);
    return {
      id,
      rawId: id,
      type: "public-key" as const,
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ["internal" as const] },
      clientExtensionResults: {},
    };
  }

  login(challenge: string, userVerified = true) {
    this.counter++;
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: this.origin, crossOrigin: false }));
    const authData = this.authData(userVerified ? 0x05 : 0x01, false);
    const sig = sign("sha256", Buffer.concat([authData, createHash("sha256").update(clientData).digest()]), this.key.privateKey);
    const id = b64u(this.credId);
    return {
      id,
      rawId: id,
      type: "public-key" as const,
      response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(sig) },
      clientExtensionResults: {},
    };
  }
}

const cfg = passkeyConfig("http://localhost:3000");
let t: Awaited<ReturnType<typeof createTestDb>>;
let userId: string;
let adminId: string;
const user = () => ({ id: userId, email: "u@x.org", name: "U" });

beforeAll(async () => {
  t = await createTestDb();
}, 60_000);
afterAll(async () => t.close());

beforeEach(async () => {
  await t.db.delete(schema.users);
  const hash = await hashPassword("old-password-123");
  [{ id: userId }, { id: adminId }] = await t.db
    .insert(schema.users)
    .values([
      { email: "u@x.org", name: "U", role: "agent", passwordHash: hash },
      { email: "a@x.org", name: "A", role: "admin", passwordHash: hash },
    ])
    .returning({ id: schema.users.id });
});

async function enroll(auth = new SoftAuthenticator(cfg.origin, cfg.rpID), name = "My phone") {
  const start = await startPasskeyRegistration(t.db, user(), cfg);
  if (!start.ok) throw new Error(start.error);
  const r = await finishPasskeyRegistration(t.db, userId, start.challengeId, auth.register(start.options.challenge), name, cfg);
  return { auth, r };
}

describe("passkeys", () => {
  it("config comes from APP_URL", () => {
    expect(passkeyConfig("https://crm.saimum.org/")).toEqual({ rpID: "crm.saimum.org", origin: "https://crm.saimum.org", rpName: "Saimum CRM" });
  });

  it("registers a device and signs that person in with it", async () => {
    const { auth, r } = await enroll();
    expect(r.ok).toBe(true);
    expect((await listPasskeys(t.db, userId)).map((p) => p.name)).toEqual(["My phone"]);

    const s = await startPasskeyLogin(t.db, cfg);
    const login = await finishPasskeyLogin(t.db, s.challengeId, auth.login(s.options.challenge), cfg);
    expect(login).toEqual({ ok: true, userId });
    const [pk] = await t.db.select().from(schema.passkeys);
    expect(pk.counter).toBe(1);
    expect(pk.lastUsedAt).not.toBeNull();
  });

  it("a challenge works once only, and not after it expires", async () => {
    const { auth } = await enroll();
    const s = await startPasskeyLogin(t.db, cfg);
    expect((await finishPasskeyLogin(t.db, s.challengeId, auth.login(s.options.challenge), cfg)).ok).toBe(true);
    // replay of the same challenge
    expect((await finishPasskeyLogin(t.db, s.challengeId, auth.login(s.options.challenge), cfg)).ok).toBe(false);

    const old = await startPasskeyLogin(t.db, cfg, new Date(Date.now() - 10 * 60 * 1000));
    expect((await finishPasskeyLogin(t.db, old.challengeId, auth.login(old.options.challenge), cfg)).ok).toBe(false);
    expect((await finishPasskeyLogin(t.db, undefined, auth.login("x"), cfg)).ok).toBe(false);
  });

  it("rejects an unknown device, a forged signature, a wrong site and no fingerprint check", async () => {
    const { auth } = await enroll();
    const stranger = new SoftAuthenticator(cfg.origin, cfg.rpID);
    let s = await startPasskeyLogin(t.db, cfg);
    expect(await finishPasskeyLogin(t.db, s.challengeId, stranger.login(s.options.challenge), cfg)).toEqual({ ok: false, error: "এই ডিভাইস দিয়ে লগইন করা যায়নি।" });

    s = await startPasskeyLogin(t.db, cfg);
    const forged = stranger.login(s.options.challenge);
    forged.id = forged.rawId = auth.login("ignored").id; // right id, wrong key
    expect((await finishPasskeyLogin(t.db, s.challengeId, forged, cfg)).ok).toBe(false);

    const phishing = new SoftAuthenticator("https://evil.example", cfg.rpID);
    Object.assign(phishing, { credId: auth.credId, key: auth.key, counter: 10 });
    s = await startPasskeyLogin(t.db, cfg);
    expect((await finishPasskeyLogin(t.db, s.challengeId, phishing.login(s.options.challenge), cfg)).ok).toBe(false);

    auth.counter = 20;
    s = await startPasskeyLogin(t.db, cfg);
    expect((await finishPasskeyLogin(t.db, s.challengeId, auth.login(s.options.challenge, false), cfg)).ok).toBe(false);
  });

  it("a deactivated person cannot sign in with a passkey", async () => {
    const { auth } = await enroll();
    await t.db.update(schema.users).set({ active: false }).where(eq(schema.users.id, userId));
    const s = await startPasskeyLogin(t.db, cfg);
    expect((await finishPasskeyLogin(t.db, s.challengeId, auth.login(s.options.challenge), cfg)).ok).toBe(false);
  });

  it("a registration challenge belongs to the person who asked for it", async () => {
    const start = await startPasskeyRegistration(t.db, user(), cfg);
    if (!start.ok) throw new Error();
    const auth = new SoftAuthenticator(cfg.origin, cfg.rpID);
    const r = await finishPasskeyRegistration(t.db, adminId, start.challengeId, auth.register(start.options.challenge), "x", cfg);
    expect(r.ok).toBe(false);
    expect(await listPasskeys(t.db, adminId)).toEqual([]);
  });

  it("validates the device name and refuses the same device twice", async () => {
    expect((await enroll(undefined, "  ")).r).toEqual({ ok: false, error: "ডিভাইসের নাম ১–৬০ অক্ষরের হতে হবে।" });
    const { auth } = await enroll();
    expect((await enroll(auth)).r).toEqual({ ok: false, error: "এই ডিভাইস আগেই যোগ করা আছে।" });
  });

  it("only the owner can remove a passkey; an admin password reset removes them all", async () => {
    await enroll();
    const [pk] = await listPasskeys(t.db, userId);
    expect((await deletePasskey(t.db, adminId, pk.id)).ok).toBe(false);
    expect((await deletePasskey(t.db, userId, pk.id)).ok).toBe(true);
    expect(await listPasskeys(t.db, userId)).toEqual([]);

    await enroll();
    expect((await resetMemberPassword(t.db, adminId, userId)).ok).toBe(true);
    expect(await listPasskeys(t.db, userId)).toEqual([]);
  });
});
