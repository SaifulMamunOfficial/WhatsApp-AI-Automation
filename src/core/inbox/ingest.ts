import { and, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import type { IdentityChange, MessageChange, NormalizedMessage, StatusUpdate, WebhookEvents } from "@/channels/types";
import { isBsuid, isWhatsAppPhone } from "@/channels/whatsapp/recipient";
import { publishInboxEvent } from "./events";
import { ingestContactSync } from "@/core/contacts/sync";
import { ingestHistoryChunk } from "./history";
import { applyTemplateStatusEvents } from "@/core/broadcast/templates";
import { isOptOutText } from "@/core/contacts/consent";
import { CONSENT_NO_ID, CONSENT_YES_ID } from "@/core/automation/config";

// Channel-neutral ingestion: turns normalized webhook events into contacts,
// conversations and messages. It must be fast (webhooks answer 200 quickly) and
// idempotent (Meta retries; the same wamid/mid can arrive more than once).

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface IngestResult {
  stored: number;
  duplicates: number;
  unknownChannel: number;
  statusesApplied: number;
  /** Earlier messages edited or deleted by their sender. */
  changesApplied: number;
  /** Coexistence: past messages imported from history chunks. */
  historyMessages: number;
  /** Coexistence: contacts added from the phone's address book. */
  contactsSynced: number;
  /** Templates whose status changed (Meta review result, pause, ...). */
  templatesUpdated: number;
  /** Customers who withdrew consent by replying with a stop word. */
  optedOut: number;
  /** Newly stored live customer messages: the automation engine runs on these. */
  newInbound: { conversationId: string; messageExternalId: string }[];
  /** Newly stored messages with an attached file: ids of message_media rows waiting to be downloaded. */
  newMedia: string[];
  failed: number;
}

type MessageOutcome = "stored" | "duplicate" | "unknown_channel";

const PREVIEW_MAX = 200;

function previewOf(m: NormalizedMessage): string {
  const text = m.text?.trim();
  return (text ? text : `[${m.type}]`).slice(0, PREVIEW_MAX);
}

export async function ingestEvents(db: Db, events: WebhookEvents): Promise<IngestResult> {
  const result: IngestResult = {
    stored: 0,
    duplicates: 0,
    unknownChannel: 0,
    statusesApplied: 0,
    changesApplied: 0,
    historyMessages: 0,
    contactsSynced: 0,
    templatesUpdated: 0,
    optedOut: 0,
    newInbound: [],
    newMedia: [],
    failed: 0,
  };
  let firstError: unknown;

  // Changed/shared WhatsApp ids first, so the messages in this batch find the right identity.
  if (events.identityChanges?.length) {
    try {
      await applyIdentityChanges(db, events.identityChanges);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }

  // Oldest first so conversation previews and "last message" end up correct.
  const messages = [...events.messages].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  for (const m of messages) {
    try {
      const { outcome, conversationId, mediaId } = await ingestMessage(db, m);
      if (outcome === "stored") {
        result.stored++;
        if (mediaId) result.newMedia.push(mediaId);
        // Published after the transaction committed, so listeners always see the data.
        if (conversationId) {
          publishInboxEvent({ type: "conversation", conversationId });
          if (m.direction === "inbound" && m.source === "api" && m.type !== "reaction") {
            result.newInbound.push({ conversationId, messageExternalId: m.externalId });
            if (m.type === "text" && isOptOutText(m.text) && (await withdrawConsent(db, conversationId))) result.optedOut++;
            if (m.replyId) await applyConsentReply(db, conversationId, m.replyId);
          }
        }
      } else if (outcome === "duplicate") result.duplicates++;
      else result.unknownChannel++;
    } catch (err) {
      // Keep processing the rest of the batch, then fail the request so Meta retries.
      // Retrying is safe because ingestion is idempotent.
      result.failed++;
      firstError ??= err;
    }
  }

  // After this batch's messages, so an edit that arrives together with its original finds it.
  for (const c of events.changes ?? []) {
    try {
      result.changesApplied += await applyMessageChange(db, c);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }

  for (const s of events.statuses) {
    try {
      result.statusesApplied += await applyStatus(db, s);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }

  if (events.templateStatus?.length) {
    try {
      result.templatesUpdated += await applyTemplateStatusEvents(db, events.templateStatus);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }

  // WhatsApp Coexistence: contacts first, so history threads attach to named contacts.
  if (events.contactSync?.length) {
    try {
      result.contactsSynced += await ingestContactSync(db, events.contactSync);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }
  for (const chunk of events.history ?? []) {
    try {
      result.historyMessages += await ingestHistoryChunk(db, chunk);
    } catch (err) {
      result.failed++;
      firstError ??= err;
    }
  }

  if (firstError) throw firstError;
  return result;
}

async function ingestMessage(
  db: Db,
  m: NormalizedMessage,
): Promise<{ outcome: MessageOutcome; conversationId?: string; mediaId?: string }> {
  const [channel] = await db
    .select({ id: schema.channels.id })
    .from(schema.channels)
    .where(and(eq(schema.channels.type, m.channelType), eq(schema.channels.externalId, m.channelExternalId)))
    .limit(1);
  if (!channel) return { outcome: "unknown_channel" };

  return db.transaction(async (tx) => {
    const [dup] = await tx
      .select({ id: schema.messages.id })
      .from(schema.messages)
      .where(eq(schema.messages.externalId, m.externalId))
      .limit(1);
    if (dup) return { outcome: "duplicate" as const };

    const identity = await ensureIdentity(tx, channel.id, m);
    const conversationId = await ensureConversation(tx, channel.id, identity, m);

    const inserted = await tx
      .insert(schema.messages)
      .values({
        conversationId,
        channelId: channel.id,
        externalId: m.externalId,
        direction: m.direction,
        source: m.source,
        type: m.type,
        body: m.text ?? null,
        status: "sent",
        sentAt: m.timestamp,
        replyToExternalId: m.replyToExternalId ?? null,
        raw: m.raw ?? null,
      })
      .onConflictDoNothing({ target: schema.messages.externalId })
      .returning({ id: schema.messages.id });
    if (inserted.length === 0) return { outcome: "duplicate" as const }; // lost a race with a concurrent delivery

    let mediaId: string | undefined;
    if (m.media) {
      const [media] = await tx
        .insert(schema.messageMedia)
        .values({ messageId: inserted[0].id, refKind: m.media.kind, ref: m.media.ref, mimeType: m.media.mimeType ?? null, fileName: m.media.fileName ?? null })
        .onConflictDoNothing()
        .returning({ id: schema.messageMedia.id });
      mediaId = media?.id;
    }

    // A reaction is shown on the message it reacts to. It is not a new message: no preview, unread,
    // reply-window, bot pause or bot reply.
    if (m.type !== "reaction") await touchConversation(tx, conversationId, m);
    return { outcome: "stored" as const, conversationId, mediaId };
  });
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function ensureIdentity(tx: Tx, channelId: string, m: NormalizedMessage) {
  return ensureIdentityByKey(tx, channelId, m.contactExternalId, m.contactName, m.contactBsuid);
}

/**
 * Finds or creates the contact + identity for a customer on a channel. Safe against
 * concurrent creation. Also fills in a name the contact never had.
 *
 * WhatsApp: `contactBsuid` is the user's business-scoped id. The same person can arrive by phone
 * number one day and by BSUID only the next (Meta drops the number for username users), so an
 * identity is found by either, and the two are linked on the identity when both are known.
 */
export async function ensureIdentityByKey(
  tx: Tx,
  channelId: string,
  contactExternalId: string,
  contactName?: string,
  contactBsuid?: string,
) {
  const ci = schema.contactIdentities;
  const keys = [...new Set([contactExternalId, contactBsuid].filter((k): k is string => !!k))];
  const find = async () => {
    const rows = await tx
      .select({ id: ci.id, contactId: ci.contactId, externalId: ci.externalId, bsuid: ci.bsuid })
      .from(ci)
      .where(and(eq(ci.channelId, channelId), or(inArray(ci.externalId, keys), inArray(ci.bsuid, keys))))
      .limit(5);
    // Prefer the identity known by exactly this id (normally the phone number).
    return rows.find((r) => r.externalId === contactExternalId) ?? rows[0];
  };

  let identity: { id: string; contactId: string } | undefined = await find();
  if (identity) {
    const found = identity as { id: string; contactId: string; externalId: string; bsuid: string | null };
    await relinkIdentity(tx, channelId, found, {
      bsuid: contactBsuid,
      // A phone number replaces a BSUID as the address once we learn it.
      externalId: isWhatsAppPhone(contactExternalId) && !isWhatsAppPhone(found.externalId) ? contactExternalId : undefined,
    });
  }

  if (!identity) {
    const [defStage] = await tx
      .select({ id: schema.lifecycleStages.id })
      .from(schema.lifecycleStages)
      .where(eq(schema.lifecycleStages.isDefault, true))
      .limit(1);

    const [contact] = await tx
      .insert(schema.contacts)
      .values({ name: contactName ?? null, stageId: defStage?.id ?? null })
      .returning({ id: schema.contacts.id });
    const created = await tx
      .insert(schema.contactIdentities)
      .values({
        contactId: contact.id,
        channelId,
        externalId: contactExternalId,
        bsuid: contactBsuid ?? (isBsuid(contactExternalId) ? contactExternalId : null),
        displayName: contactName ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: schema.contactIdentities.id, contactId: schema.contactIdentities.contactId });

    if (created.length) {
      identity = created[0];
    } else {
      // A concurrent request created it first: drop our orphan contact and use theirs.
      await tx.delete(schema.contacts).where(eq(schema.contacts.id, contact.id));
      identity = await find();
      if (!identity) throw new Error("contact identity vanished during creation");
    }
  } else if (contactName) {
    // Keep names fresh, and fill a contact's name if it never had one.
    await tx
      .update(schema.contactIdentities)
      .set({ displayName: contactName })
      .where(eq(schema.contactIdentities.id, identity.id));
    await tx
      .update(schema.contacts)
      .set({ name: contactName, updatedAt: new Date() })
      .where(and(eq(schema.contacts.id, identity.contactId), sql`${schema.contacts.name} is null`));
  }

  return identity;
}

/**
 * Sets a new BSUID and/or address (externalId) on an identity, each only when no other identity
 * of the channel already uses that value (the unique constraints would abort the transaction).
 * Two identities of one person stay separate then; staff can merge the contacts.
 */
async function relinkIdentity(
  tx: Tx,
  channelId: string,
  identity: { id: string; externalId: string; bsuid: string | null },
  next: { bsuid?: string; externalId?: string },
) {
  const ci = schema.contactIdentities;
  const taken = async (column: typeof ci.bsuid | typeof ci.externalId, value: string) => {
    const [row] = await tx
      .select({ id: ci.id })
      .from(ci)
      .where(and(eq(ci.channelId, channelId), eq(column, value), sql`${ci.id} <> ${identity.id}`))
      .limit(1);
    return !!row;
  };
  const set: { bsuid?: string; externalId?: string } = {};
  if (next.bsuid && next.bsuid !== identity.bsuid && !(await taken(ci.bsuid, next.bsuid))) set.bsuid = next.bsuid;
  if (next.externalId && next.externalId !== identity.externalId && !(await taken(ci.externalId, next.externalId))) set.externalId = next.externalId;
  if (set.bsuid || set.externalId) await tx.update(ci).set(set).where(eq(ci.id, identity.id));
}

/**
 * WhatsApp: a customer changed their number or BSUID, or shared their number with our
 * "request contact info" button. Moves the new ids onto the identity we already know, so the
 * conversation continues and replies go to the right address (never to an old number that
 * may now belong to someone else).
 */
export async function applyIdentityChanges(db: Db, changes: IdentityChange[]): Promise<number> {
  let applied = 0;
  for (const c of changes) {
    if (!c.previousBsuid) continue;
    const [channel] = await db
      .select({ id: schema.channels.id })
      .from(schema.channels)
      .where(and(eq(schema.channels.type, c.channelType), eq(schema.channels.externalId, c.channelExternalId)))
      .limit(1);
    if (!channel) continue;
    const ci = schema.contactIdentities;
    const conversationId = await db.transaction(async (tx) => {
      const [identity] = await tx
        .select({ id: ci.id, externalId: ci.externalId, bsuid: ci.bsuid, conversationId: schema.conversations.id })
        .from(ci)
        .leftJoin(schema.conversations, eq(schema.conversations.identityId, ci.id))
        .where(and(eq(ci.channelId, channel.id), or(eq(ci.bsuid, c.previousBsuid!), eq(ci.externalId, c.previousBsuid!))))
        .limit(1);
      if (!identity) return undefined; // a customer we never talked to
      const externalId =
        c.kind === "number_shared"
          ? c.phone && !isWhatsAppPhone(identity.externalId) ? c.phone : undefined
          : (c.phone ?? c.bsuid); // changed: the old number/BSUID must no longer be the address
      await relinkIdentity(tx, channel.id, identity, { bsuid: c.bsuid, externalId });
      applied++;
      return identity.conversationId;
    });
    if (conversationId) publishInboxEvent({ type: "conversation", conversationId });
  }
  return applied;
}

async function ensureConversation(
  tx: Tx,
  channelId: string,
  identity: { id: string; contactId: string },
  m: NormalizedMessage,
): Promise<string> {
  await tx
    .insert(schema.conversations)
    .values({
      channelId,
      contactId: identity.contactId,
      identityId: identity.id,
      lastMessageAt: m.timestamp,
    })
    .onConflictDoNothing({ target: [schema.conversations.channelId, schema.conversations.identityId] });

  const [conv] = await tx
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(and(eq(schema.conversations.channelId, channelId), eq(schema.conversations.identityId, identity.id)))
    .limit(1);
  return conv.id;
}

const IN_FLIGHT_MS = 2 * 60 * 1000;

/** Is a message we sent through the API, with this echo's text, still waiting for its id here? */
async function ownMessageInFlight(tx: Tx, conversationId: string, m: NormalizedMessage): Promise<boolean> {
  const msg = schema.messages;
  const since = new Date(m.timestamp.getTime() - IN_FLIGHT_MS);
  const [row] = await tx
    .select({ id: msg.id })
    .from(msg)
    .where(
      and(
        eq(msg.conversationId, conversationId),
        eq(msg.direction, "outbound"),
        eq(msg.source, "api"),
        eq(msg.status, "pending"),
        isNull(msg.externalId),
        gte(msg.sentAt, since),
        m.text ? eq(msg.body, m.text) : ne(msg.type, "text"),
      ),
    )
    .limit(1);
  return !!row;
}

async function touchConversation(tx: Tx, conversationId: string, m: NormalizedMessage) {
  const iso = m.timestamp.toISOString();
  const preview = previewOf(m);
  const c = schema.conversations;

  // A late-arriving older message must not rewind "last message" or its preview.
  const base = {
    lastMessageAt: sql`greatest(${c.lastMessageAt}, ${iso}::timestamptz)`,
    lastMessagePreview: sql`case when ${iso}::timestamptz >= ${c.lastMessageAt} then ${preview} else ${c.lastMessagePreview} end`,
  };

  if (m.direction === "inbound") {
    await tx
      .update(c)
      .set({
        ...base,
        lastCustomerMessageAt: sql`greatest(coalesce(${c.lastCustomerMessageAt}, ${iso}::timestamptz), ${iso}::timestamptz)`,
        unreadCount: sql`${c.unreadCount} + 1`,
        status: "open",
      })
      .where(eq(c.id, conversationId));
  } else {
    // A human replied from the phone / page inbox: the bot must stay silent here.
    // Unless it is the echo of our own message still being sent: the provider can echo it back
    // before we record its id, and then it must not count as a person stepping in.
    const humanReply = (m.source === "phone_app" || m.source === "page_inbox") && !(await ownMessageInFlight(tx, conversationId, m));
    await tx
      .update(c)
      .set({
        ...base,
        lastOutboundMessageAt: sql`greatest(coalesce(${c.lastOutboundMessageAt}, ${iso}::timestamptz), ${iso}::timestamptz)`,
        ...(humanReply ? { botPaused: true, needsHuman: false } : {}),
      })
      .where(eq(c.id, conversationId));
  }
}

// A status may only move forward (pending < sent < delivered < read); webhooks can
// arrive out of order. `failed` only applies to messages not yet delivered.
const APPLIES_OVER: Record<StatusUpdate["status"], (typeof schema.messages.$inferSelect.status)[]> = {
  sent: ["pending"],
  delivered: ["pending", "sent"],
  read: ["pending", "sent", "delivered"],
  failed: ["pending", "sent"],
};

async function applyStatus(db: Db, s: StatusUpdate): Promise<number> {
  const updated = await db
    .update(schema.messages)
    .set({ status: s.status, error: s.status === "failed" ? (s.error ?? "failed") : null })
    .where(and(eq(schema.messages.externalId, s.externalId), inArray(schema.messages.status, APPLIES_OVER[s.status])))
    .returning({ id: schema.messages.id, conversationId: schema.messages.conversationId });
  for (const row of updated) publishInboxEvent({ type: "conversation", conversationId: row.conversationId });
  return updated.length;
}

/** The customer tapped a button of the consent question: record their answer. */
async function applyConsentReply(db: Db, conversationId: string, replyId: string) {
  if (replyId !== CONSENT_YES_ID && replyId !== CONSENT_NO_ID) return;
  const [conv] = await db.select({ contactId: schema.conversations.contactId }).from(schema.conversations).where(eq(schema.conversations.id, conversationId)).limit(1);
  if (!conv) return;
  const yes = replyId === CONSENT_YES_ID;
  await db
    .update(schema.contacts)
    .set({ optedIn: yes, optInSource: yes ? "customer_button" : "customer_declined", ...(yes ? { optedInAt: new Date() } : {}), updatedAt: new Date() })
    .where(eq(schema.contacts.id, conv.contactId));
}

/** A customer replied with a stop word: they no longer receive broadcasts. */
async function withdrawConsent(db: Db, conversationId: string): Promise<boolean> {
  const [conv] = await db.select({ contactId: schema.conversations.contactId }).from(schema.conversations).where(eq(schema.conversations.id, conversationId)).limit(1);
  if (!conv) return false;
  const done = await db
    .update(schema.contacts)
    .set({ optedIn: false, optInSource: "customer_stop", updatedAt: new Date() })
    .where(and(eq(schema.contacts.id, conv.contactId), eq(schema.contacts.optedIn, true)))
    .returning({ id: schema.contacts.id });
  return done.length > 0;
}

/**
 * An edit or deletion of an earlier message: changes that message in place (never a new message, no
 * bot reply, no unread). Only the newest edit wins, so a redelivered or late older edit is ignored.
 * A change for a message we never stored (sent before we connected) is dropped.
 */
async function applyMessageChange(db: Db, c: MessageChange): Promise<number> {
  const msg = schema.messages;
  const [row] = await db
    .select({ id: msg.id, conversationId: msg.conversationId })
    .from(msg)
    .innerJoin(schema.channels, eq(schema.channels.id, msg.channelId))
    .where(and(eq(msg.externalId, c.originalExternalId), eq(schema.channels.type, c.channelType), eq(schema.channels.externalId, c.channelExternalId)))
    .limit(1);
  if (!row) return 0;

  const updated =
    c.kind === "delete"
      ? await db.update(msg).set({ deletedAt: c.timestamp }).where(and(eq(msg.id, row.id), isNull(msg.deletedAt))).returning({ id: msg.id })
      : await db
          .update(msg)
          .set({ body: c.text ?? null, editedAt: c.timestamp })
          .where(and(eq(msg.id, row.id), or(isNull(msg.editedAt), lt(msg.editedAt, c.timestamp))))
          .returning({ id: msg.id });
  if (updated.length) publishInboxEvent({ type: "conversation", conversationId: row.conversationId });
  return updated.length;
}
