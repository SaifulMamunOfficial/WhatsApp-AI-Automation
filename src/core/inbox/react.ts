import { and, eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import type { SendResult } from "@/channels/types";
import { sendWhatsAppReaction } from "@/channels/whatsapp/sender";
import { publishInboxEvent } from "./events";
import type { Db } from "./ingest";
import { replyWindow } from "./window";

// Staff react to a message with an emoji, as in WhatsApp (press and hold / hover a message).
// WhatsApp only: Messenger's Send API has no reactions. Stored like an incoming reaction (a
// type=reaction row pointing at the message), so the inbox shows it as a chip under the message and
// it never changes the preview, unread count, reply window or the bot. Sending the same emoji again
// takes it away (an empty emoji).

export interface ReactDeps {
  send?: (input: { channelExternalId: string; accessToken: string; to: string; messageId: string; emoji: string }) => Promise<SendResult>;
  now?: () => Date;
}

export type ReactResult = { ok: true } | { ok: false; error: string };

/** One emoji (with its modifiers / joiners), nothing else; "" removes our reaction. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}‍️⃣#*0-9])+$/u;

export async function reactToMessage(
  db: Db,
  deps: ReactDeps,
  input: { conversationId: string; messageId: string; userId: string; emoji: string },
): Promise<ReactResult> {
  const fail = (error: string) => ({ ok: false as const, error });
  const emoji = input.emoji.trim();
  if (emoji !== "" && (emoji.length > 16 || !EMOJI.test(emoji))) return fail("শুধু একটি ইমোজি দিয়ে রিঅ্যাকশন দেওয়া যায়।");

  const [row] = await db
    .select({ conversation: schema.conversations, channel: schema.channels, toId: schema.contactIdentities.externalId })
    .from(schema.conversations)
    .innerJoin(schema.channels, eq(schema.channels.id, schema.conversations.channelId))
    .innerJoin(schema.contactIdentities, eq(schema.contactIdentities.id, schema.conversations.identityId))
    .where(eq(schema.conversations.id, input.conversationId))
    .limit(1);
  if (!row) return fail("কথোপকথন পাওয়া যায়নি।");
  const { conversation, channel } = row;
  if (channel.type !== "whatsapp") return fail("রিঅ্যাকশন শুধু WhatsApp-এ দেওয়া যায়।");
  if (!channel.accessTokenEncrypted || channel.status === "disconnected") return fail("এই চ্যানেল এখনো সংযুক্ত নয় বা বিচ্ছিন্ন।");

  const [target] = await db
    .select({ externalId: schema.messages.externalId, type: schema.messages.type })
    .from(schema.messages)
    .where(and(eq(schema.messages.id, input.messageId), eq(schema.messages.conversationId, conversation.id)))
    .limit(1);
  if (!target?.externalId || target.type === "reaction") return fail("এই মেসেজে রিঅ্যাকশন দেওয়া যায় না।");

  const now = deps.now?.() ?? new Date();
  if (replyWindow(channel.type, conversation.lastCustomerMessageAt, { now, sender: "human" }).mode !== "open") {
    return fail("২৪ ঘণ্টা পার হয়ে গেছে। WhatsApp-এ এখন রিঅ্যাকশন দেওয়া যায় না।");
  }

  let externalId: string;
  try {
    ({ externalId } = await (deps.send ?? sendWhatsAppReaction)({
      channelExternalId: channel.externalId,
      accessToken: decryptSecret(channel.accessTokenEncrypted),
      to: row.toId,
      messageId: target.externalId,
      emoji,
    }));
  } catch (err) {
    return fail(err instanceof Error ? err.message : "রিঅ্যাকশন দেওয়া যায়নি।");
  }

  // Only after Meta accepted it: a reaction that failed is simply not shown.
  await db
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      channelId: channel.id,
      direction: "outbound",
      source: "api",
      type: "reaction",
      body: emoji,
      externalId,
      status: "sent",
      sentByUserId: input.userId,
      sentAt: now,
      raw: { reaction: { message_id: target.externalId, emoji } },
    })
    .onConflictDoNothing({ target: schema.messages.externalId });
  publishInboxEvent({ type: "conversation", conversationId: conversation.id });
  return { ok: true };
}
