import { and, eq, isNull, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import type { SendResult, SendTextInput } from "@/channels/types";
import { sendWhatsAppButtons } from "@/channels/whatsapp/sender";
import { publishInboxEvent } from "@/core/inbox/events";
import type { Db } from "@/core/inbox/ingest";
import { replyWindow } from "@/core/inbox/window";
import { CONSENT_NO_ID, CONSENT_YES_ID, consentConfig } from "./config";

// Asks a WhatsApp customer ONCE, right after their first message, whether they want broadcast
// messages ("yes" / "no" buttons). Answering in the open 24h window is free and needs no template.
// A tap is recorded by ingest (applyConsentReply). Runs whether or not the reply bot is on: it is
// a separate admin switch (automation kind "consent").

export interface ConsentDeps {
  sendButtons?: (input: Omit<SendTextInput, "humanAgent"> & { buttons: { id: string; title: string }[] }) => Promise<SendResult>;
  now?: () => Date;
}

export type ConsentOutcome =
  | { asked: true; messageId: string }
  | { asked: false; reason: "off" | "not_found" | "not_whatsapp" | "not_live" | "already" | "channel_not_ready" | "window_closed" | "send_failed"; error?: string };

/** Customers who already answered, or withdrew with STOP, are never asked. */
const NEVER_ASK_SOURCES = ["customer_stop", "customer_declined", "customer_button"];

export async function askConsentIfDue(db: Db, deps: ConsentDeps, target: { conversationId: string; messageExternalId: string }): Promise<ConsentOutcome> {
  const a = schema.automations;
  const [rule] = await db.select({ config: a.config }).from(a).where(and(eq(a.kind, "consent"), eq(a.enabled, true), isNull(a.channelId))).limit(1);
  if (!rule) return { asked: false, reason: "off" };
  const config = consentConfig.safeParse(rule.config ?? {});
  if (!config.success) return { asked: false, reason: "off" };

  const [row] = await db
    .select({ message: schema.messages, conversation: schema.conversations, channel: schema.channels, contact: schema.contacts, toId: schema.contactIdentities.externalId })
    .from(schema.messages)
    .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
    .innerJoin(schema.channels, eq(schema.channels.id, schema.messages.channelId))
    .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
    .innerJoin(schema.contactIdentities, eq(schema.contactIdentities.id, schema.conversations.identityId))
    .where(and(eq(schema.messages.externalId, target.messageExternalId), eq(schema.messages.conversationId, target.conversationId)))
    .limit(1);
  if (!row) return { asked: false, reason: "not_found" };
  const { message, conversation, channel, contact } = row;

  if (channel.type !== "whatsapp") return { asked: false, reason: "not_whatsapp" };
  if (message.direction !== "inbound" || message.source !== "api") return { asked: false, reason: "not_live" };
  // The customer's tap on our own buttons must not trigger the question again.
  if (contact.optedIn || contact.consentAskedAt || (contact.optInSource && NEVER_ASK_SOURCES.includes(contact.optInSource))) return { asked: false, reason: "already" };
  if (!channel.accessTokenEncrypted || channel.status === "disconnected") return { asked: false, reason: "channel_not_ready" };

  const now = deps.now?.() ?? new Date();
  if (replyWindow(channel.type, conversation.lastCustomerMessageAt, { now, sender: "bot" }).mode !== "open") return { asked: false, reason: "window_closed" };

  // Claim: only one worker/retry ever asks this contact.
  const c = schema.contacts;
  const claimed = await db
    .update(c)
    .set({ consentAskedAt: now })
    .where(and(eq(c.id, contact.id), isNull(c.consentAskedAt), eq(c.optedIn, false)))
    .returning({ id: c.id });
  if (claimed.length === 0) return { asked: false, reason: "already" };

  const { text, yes, no } = config.data;
  const [pending] = await db
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      channelId: channel.id,
      direction: "outbound",
      source: "api",
      type: "interactive",
      body: `${text}\n[${yes}] [${no}]`,
      status: "pending",
      sentByBot: true,
      sentAt: now,
      raw: { interactive: "consent_question" },
    })
    .returning({ id: schema.messages.id });

  try {
    const { externalId } = await (deps.sendButtons ?? sendWhatsAppButtons)({
      channelExternalId: channel.externalId,
      accessToken: decryptSecret(channel.accessTokenEncrypted),
      to: row.toId,
      text,
      buttons: [
        { id: CONSENT_YES_ID, title: yes },
        { id: CONSENT_NO_ID, title: no },
      ],
    });
    await db.update(schema.messages).set({ externalId, status: "sent" }).where(eq(schema.messages.id, pending.id));
  } catch (err) {
    const error = err instanceof Error ? err.message : "send failed";
    await db.update(schema.messages).set({ status: "failed", error }).where(eq(schema.messages.id, pending.id));
    // Not asked after all: allow a later message to try again.
    await db.update(c).set({ consentAskedAt: null }).where(eq(c.id, contact.id));
    publishInboxEvent({ type: "conversation", conversationId: conversation.id });
    return { asked: false, reason: "send_failed", error };
  }

  // The question is not a reply to the customer: the conversation stays "unreplied" for staff
  // (last_outbound_message_at and the preview are left alone).
  await db.update(schema.conversations).set({ lastMessageAt: sql`greatest(${schema.conversations.lastMessageAt}, ${now.toISOString()}::timestamptz)` }).where(eq(schema.conversations.id, conversation.id));
  publishInboxEvent({ type: "conversation", conversationId: conversation.id });
  return { asked: true, messageId: pending.id };
}
