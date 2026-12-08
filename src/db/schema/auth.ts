import { bigint, boolean, index, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Placeholder table so the migration pipeline can be verified end to end.
export const appMeta = pgTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userRole = pgEnum("user_role", ["admin", "agent"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Always stored lowercase (normalized in code).
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: userRole("role").notNull().default("agent"),
  active: boolean("active").notNull().default(true),
  // Set when an admin creates the account or resets the password: the person must choose their own
  // password before using anything else.
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Database sessions. The cookie holds a random token; only its SHA-256 hash is stored,
// so a database leak does not expose usable session tokens.
export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Passkeys (WebAuthn): sign in with a fingerprint, face or device PIN. Only the public key is
// stored; the private key never leaves the person's device.
export const passkeys = pgTable(
  "passkeys",
  {
    // Credential ID, base64url.
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // COSE public key, base64url.
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    // Comma-separated authenticator transports ("internal,hybrid").
    transports: text("transports"),
    backedUp: boolean("backed_up").notNull().default(false),
    // Label the person chose ("My phone").
    name: text("name").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("passkeys_user_idx").on(t.userId)],
);

// Single-use WebAuthn challenges. The browser holds only a random id (httpOnly cookie, its
// SHA-256 hash is stored here), so a challenge can be checked and consumed exactly once.
export const authChallenges = pgTable("auth_challenges", {
  idHash: text("id_hash").primaryKey(),
  challenge: text("challenge").notNull(),
  // "register" (needs the signed-in user) or "login".
  purpose: text("purpose").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
