import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { channels } from "./channels";

// Customizable stages for the customer pipeline (e.g. New Lead, Interested, Customer)
export const lifecycleStages = pgTable(
  "lifecycle_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    colorKey: text("color_key").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lifecycle_stages_default_idx").on(t.isDefault).where(sql`is_default = true`),
    index("lifecycle_stages_sort_order_idx").on(t.sortOrder),
  ],
);

// One real person. May have several identities (WhatsApp number, Facebook PSID).
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"),
    stageId: uuid("stage_id").references(() => lifecycleStages.id, { onDelete: "set null" }),
    notes: text("notes"),
    // Explicit consent to receive marketing/broadcast messages. Broadcasts go ONLY to opted-in contacts.
    optedIn: boolean("opted_in").notNull().default(false),
    optedInAt: timestamp("opted_in_at", { withTimezone: true }),
    // How consent was obtained/changed: "manual", "csv_import", "customer_stop", ...
    optInSource: text("opt_in_source"),
    // WhatsApp: when the customer was asked (once) whether they want broadcasts. Null = never asked.
    consentAskedAt: timestamp("consent_asked_at", { withTimezone: true }),
    // Admission site: what the site last said about this person after they proved who they are
    // (registration number / student ID + mobile). A snapshot for staff, never customer-edited.
    admissionKind: text("admission_kind"),
    admissionSnapshot: jsonb("admission_snapshot").$type<Record<string, unknown>>(),
    admissionCheckedAt: timestamp("admission_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contacts_stage_idx").on(t.stageId)],
);

// How a contact is known on one channel. A Facebook PSID is page-scoped, so
// identities are unique per (channel, external id).
export const contactIdentities = pgTable(
  "contact_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    // WhatsApp number (digits, E.164 without +) or Facebook PSID. For a WhatsApp user who hides
    // their number behind a username, the business-scoped user id (BSUID) until a number is known.
    externalId: text("external_id").notNull(),
    // WhatsApp only: the user's business-scoped user id, kept next to the phone number so later
    // messages that carry only the BSUID still land on the same identity and conversation.
    bsuid: text("bsuid"),
    // Name as reported by the channel (WhatsApp profile name, Facebook name).
    displayName: text("display_name"),
    // Messenger only (WhatsApp's API gives no profile pictures): our stored copy of the person's
    // Facebook profile picture (a MEDIA_DIR key; Facebook's own link expires), and when we last asked.
    avatarKey: text("avatar_key"),
    profileFetchedAt: timestamp("profile_fetched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("contact_identities_channel_external_unique").on(t.channelId, t.externalId),
    unique("contact_identities_channel_bsuid_unique").on(t.channelId, t.bsuid),
    index("contact_identities_contact_idx").on(t.contactId),
  ],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  color: text("color"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contactTags = pgTable(
  "contact_tags",
  {
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.tagId] })],
);
