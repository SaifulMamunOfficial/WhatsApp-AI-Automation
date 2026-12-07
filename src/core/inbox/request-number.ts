import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import type { SendResult, SendTextInput } from "@/channels/types";
import { isWhatsAppPhone } from "@/channels/whatsapp/recipient";
import { sendWhatsAppContactRequest } from "@/channels/whatsapp/sender";
import { CONTACT_REQUEST_TEXT } from "./customer-texts";
import { publishInboxEvent } from "./events";
import type { Db } from "./ingest";
import { replyWindow } from "./window";

// Staff ask a WhatsApp customer who hides their number (username users, known only by a BSUID)
// to share it, with Meta's "request contact info" button. When they tap it, the webhook links the
// number to the same contact (applyIdentityChanges).

export interface RequestNumberDeps {
  send?: (input: Omit<SendTextInput, "humanAgent">) => Promise<SendResult>;
  now?: () => Date;
}

export type RequestNumberResult = { ok: true; messageId: string } | { ok: false; error: string };

export async function requestPhoneNumber(
  db: Db,
  deps: RequestNumberDeps,
  input: { conversationId: string; userId: string },
): Promise<RequestNumberResult> {
  const fail = (error: string) => ({ ok: false as const, error });
  const [row] = await db
    .select({ conversation: schema.conversations, channel: schema.channels, toId: schema.contactIdentities.externalId })
    .from(schema.conversations)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.conversations.channelId))
    .innerJoin(schema.contactIdentities, eq(schema.contactIdentities.id, schema.conversations.identityId))
    .where(eq(schema.conversations.id, input.conversationId))
    .limit(1);
  if (!row) return fail("কথোপকথন পাওয়া যায়নি।");
  const { conversation, channel } = row;

  if (channel.type !== "whatsapp") return fail("নম্বর চাওয়া শুধু WhatsApp-এ যায়।");
  if (isWhatsAppPhone(row.toId)) return fail("এই গ্রাহকের নম্বর আগে থেকেই জানা।");
  if (!channel.accessTokenEncrypted || channel.status === "disconnected") return fail("এই চ্যানেল এখনো সংযুক্ত নয় বা বিচ্ছিন্ন।");

  const now = deps.now?.() ?? new Date();
  // An interactive message is free-form: only inside the 24-hour window.
  if (replyWindow(channel.type, conversation.lastCustomerMessageAt, { now, sender: "human" }).mode !== "open") {
    return fail("২৪ ঘণ্টা পার হয়ে গেছে। WhatsApp-এ এখন শুধু অনুমোদিত template পাঠানো যায়।");
  }

  const [pending] = await db
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      channelId: channel.id,
      direction: "outbound",
      source: "api",
      type: "interactive",
      body: CONTACT_REQUEST_TEXT,
      status: "pending",
      sentByUserId: input.userId,
      sentAt: now,
      raw: { interactive: "request_contact_info" },
    })
    .returning({ id: schema.messages.id });

  let externalId: string;
  try {
    ({ externalId } = await (deps.send ?? sendWhatsAppContactRequest)({
      channelExternalId: channel.externalId,
      accessToken: decryptSecret(channel.accessTokenEncrypted),
      to: row.toId,
      text: CONTACT_REQUEST_TEXT,
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "পাঠানো যায়নি।";
    await db.update(schema.messages).set({ status: "failed", error: message }).where(eq(schema.messages.id, pending.id));
    publishInboxEvent({ type: "conversation", conversationId: conversation.id });
    return fail(message);
  }

  await db.update(schema.messages).set({ externalId, status: "sent" }).where(eq(schema.messages.id, pending.id));
  await db
    .update(schema.conversations)
    .set({ lastMessageAt: now, lastOutboundMessageAt: now, lastMessagePreview: CONTACT_REQUEST_TEXT.slice(0, 200), botPaused: true, needsHuman: false })
    .where(eq(schema.conversations.id, conversation.id));
  publishInboxEvent({ type: "conversation", conversationId: conversation.id });
  return { ok: true, messageId: pending.id };
}
