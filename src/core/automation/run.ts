import { and, asc, desc, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { answerFromKnowledge, UNSEEN_MESSAGE_FOR_AI, type AnswerResult } from "@/core/ai/answer";
import { getActiveProvider } from "@/core/ai/config";
import type { AiProvider } from "@/core/ai/providers";
import { retrieveArticles } from "@/core/ai/retrieve";
import { getAiInstructions } from "@/core/ai/instructions";
import { publishInboxEvent } from "@/core/inbox/events";
import type { Db } from "@/core/inbox/ingest";
import { sendReply, type SendDeps, type SendReplyResult } from "@/core/inbox/send";
import { sendBotMedia } from "@/core/inbox/send-image";
import { parseAutomation, type Automation } from "./config";
import { botDueAt, getHumanWaitMinutes, humanRepliedSince, liftPause, newerCustomerMessage } from "./bot-resume";
import { enqueue } from "@/core/jobs/queue";
import { getBotName } from "./bot-name";
import { consentTapReply } from "./consent";
import { getVoiceReplySettings } from "./voice";
import { getActiveAdmission } from "@/core/integrations/admission/client";
import { runAdmissionFlow } from "@/core/integrations/admission/flow";
import { recordAiError } from "@/core/ai/last-error";
import { decideAutomation, type AutomationContext, type Decision } from "./engine";
import { officeHoursFromEnv, type OfficeHours } from "./office-hours";
import type { Holiday } from "./holiday-rules";

export interface RunDeps {
  send: SendDeps;
  office?: OfficeHours;
  now?: () => Date;
  /** AI provider. undefined = from the environment; null = AI unavailable. */
  ai?: AiProvider | null;
  /** Minutes the bot waits for a person before answering (AI, or a paused conversation); undefined = admin setting. */
  humanWaitMinutes?: number;
}

export interface NewInbound {
  conversationId: string;
  messageExternalId: string;
}

export type AiOutcome = AnswerResult | { kind: "rate_limited" };

export type RunResult =
  /** deferUntil: nothing was done yet; run this message again at that time (waiting for a person). */
  | { decision: Decision; sent?: SendReplyResult; ai?: AiOutcome; deferUntil?: Date }
  | { decision: { action: "none"; reason: "not_found" } };

const HISTORY_FOR_AI = 10;
const HOUR = 60 * 60 * 1000;
/** The "a representative will answer" message goes at most this often per conversation. */
const HANDOFF_NOTICE_EVERY_MS = 24 * HOUR;
/** A keyword reply is not repeated word for word within this time (a customer who says salam twice gets one answer). */
const KEYWORD_REPEAT_MS = 10 * 60 * 1000;

type Row = { message: typeof schema.messages.$inferSelect; conversation: typeof schema.conversations.$inferSelect; channel: typeof schema.channels.$inferSelect };

/** Loads the facts for one stored customer message, decides, and (if due) sends the bot reply. */
export async function runAutomationForMessage(db: Db, deps: RunDeps, target: NewInbound): Promise<RunResult> {
  const [row] = await db
    .select({ message: schema.messages, conversation: schema.conversations, channel: schema.channels })
    .from(schema.messages)
    .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
    .innerJoin(schema.channels, eq(schema.channels.id, schema.messages.channelId))
    .where(and(eq(schema.messages.externalId, target.messageExternalId), eq(schema.messages.conversationId, target.conversationId)))
    .limit(1);
  if (!row) return { decision: { action: "none", reason: "not_found" } };
  const { message, channel } = row;

  // A tap on the consent buttons is an answer to our question, not something for the bot or the AI.
  if (channel.type === "whatsapp" && message.direction === "inbound" && message.source === "api") {
    const confirmation = await consentTapReply(db, message);
    if (confirmation) {
      return { decision: { action: "none", reason: "consent_reply" }, sent: await sendReply(db, deps.send, { conversationId: row.conversation.id, text: confirmation, sender: "bot" }) };
    }
  }

  const now = deps.now?.() ?? new Date();
  const waitMinutes = deps.humanWaitMinutes ?? (await getHumanWaitMinutes(db));
  const dueAt = botDueAt(message.sentAt, waitMinutes);

  // A person has been handling this conversation (bot paused). Give them a few minutes to answer
  // this message; if nobody does (busy, away, asleep) the bot takes over again.
  if (channel.botEnabled && row.conversation.botPaused && !row.conversation.needsHuman) {
    if (now < dueAt) return { decision: { action: "none", reason: "waiting_for_human" }, deferUntil: dueAt };
    const answered = await humanRepliedSince(db, row.conversation.id, message.sentAt);
    const newer = await newerCustomerMessage(db, row.conversation.id, message.sentAt);
    if (!answered && !newer && (await liftPause(db, row.conversation.id))) {
      row.conversation = { ...row.conversation, botPaused: false };
      publishInboxEvent({ type: "conversation", conversationId: row.conversation.id });
    }
  }
  const { conversation } = row;

  // Cheap exits before touching anything else.
  if (!channel.botEnabled || conversation.botPaused) {
    return { decision: decideAutomation([], baseCtx(row, 0, null, null, deps, false)) };
  }

  // Admission-site lookups (registration number / student ID + mobile) are answered from fixed
  // wording, before keywords and the AI. Text only; off unless the admin connected the site.
  if ((message.type === "image" || (message.type === "text" && message.body)) && message.source === "api" && message.direction === "inbound") {
    try {
      const senderMobile = channel.type === "whatsapp" ? await whatsappNumberOf(db, conversation.identityId) : null;
      const out = await runAdmissionFlow(db, { send: deps.send, markNeedsHuman: (id) => markNeedsHuman(db, id, { pauseBot: false }) }, { conversationId: conversation.id, contactId: conversation.contactId, text: message.body, type: message.type === "image" ? "image" : "text", senderMobile });
      if (out.handled) return { decision: { action: "none", reason: "admission" }, sent: out.sent };
    } catch (e) {
      console.error("admission flow failed", e instanceof Error ? e.message : "unknown");
    }
  }

  const rows = await db
    .select()
    .from(schema.automations)
    .where(eq(schema.automations.enabled, true))
    .orderBy(asc(schema.automations.priority));
  const automations = rows
    .map((r) => parseAutomation({ id: r.id, kind: r.kind, priority: r.priority, channelId: r.channelId, config: r.config }))
    .filter((a): a is Automation => a !== null);

  const m = schema.messages;
  const [{ inboundCount }] = await db
    .select({ inboundCount: sql<number>`count(*)::int` })
    .from(m)
    .where(and(eq(m.conversationId, conversation.id), eq(m.direction, "inbound"), eq(m.source, "api"), ne(m.type, "reaction")));
  const [previous] = await db
    .select({ at: m.sentAt })
    .from(m)
    .where(and(eq(m.conversationId, conversation.id), ne(m.id, message.id), lt(m.sentAt, message.sentAt), ne(m.type, "reaction")))
    .orderBy(desc(m.sentAt))
    .limit(1);
  const [lastBot] = await db
    .select({ at: m.sentAt })
    .from(m)
    .where(and(eq(m.conversationId, conversation.id), eq(m.sentByBot, true)))
    .orderBy(desc(m.sentAt))
    .limit(1);

  // AI is only an option when a provider is configured and there is knowledge to ground it.
  const provider = deps.ai !== undefined ? deps.ai : await getActiveProvider(db);
  const articles = provider
    ? await db.select({ id: schema.knowledgeBase.id, title: schema.knowledgeBase.title, content: schema.knowledgeBase.content }).from(schema.knowledgeBase).where(eq(schema.knowledgeBase.enabled, true))
    : [];
  const aiAvailable = !!provider && articles.length > 0;

  const holidayRows = await db
    .select({ id: schema.holidays.id, name: schema.holidays.name, startDate: schema.holidays.startDate, endDate: schema.holidays.endDate, text: schema.holidays.text })
    .from(schema.holidays)
    .where(eq(schema.holidays.enabled, true));

  const ctx = { ...baseCtx(row, inboundCount, previous?.at ?? null, lastBot?.at ?? null, deps, aiAvailable, holidayRows), voice: await getVoiceReplySettings(db) };
  const decision = decideAutomation(automations, ctx);

  if (decision.action === "voice") {
    // Staff see it at once; the customer hears from us only if nobody answers within the wait.
    if (now < dueAt) {
      await markNeedsHuman(db, conversation.id, { pauseBot: false });
      return { decision: { action: "none", reason: "waiting_for_human" }, deferUntil: dueAt };
    }
    if (await humanRepliedSince(db, conversation.id, message.sentAt)) return { decision: { action: "none", reason: "human_replied" } };
    await markNeedsHuman(db, conversation.id, { pauseBot: false });
    // Several voice notes in a row get the notice once, until a person writes.
    if (await noticeAlreadySent(db, conversation.id, decision.text)) return { decision };
    return { decision, sent: await sendReply(db, deps.send, { conversationId: conversation.id, text: decision.text, sender: "bot" }) };
  }

  if (decision.action === "ai" && provider) {
    // The AI waits for a person first: someone online answers themselves, and their reply pauses the bot.
    if (now < dueAt) return { decision: { action: "none", reason: "waiting_for_human" }, deferUntil: dueAt };
    // The customer wrote again meanwhile: only the newest message is answered (with the whole history).
    if (await newerCustomerMessage(db, conversation.id, message.sentAt)) return { decision: { action: "none", reason: "newer_message" } };
    return runAi(db, deps, { row, provider, articles, decision, automations, ctx });
  }
  if (decision.action !== "reply") return { decision };

  // The same keyword answer minutes ago (say, a second salam): say nothing rather than repeat it.
  if (decision.kind === "keyword" && (await noticeSentWithin(db, conversation.id, decision.text, KEYWORD_REPEAT_MS, now))) {
    return { decision: { action: "none", reason: "repeated_keyword" } };
  }

  if (decision.media) {
    const media = await sendBotMedia(db, deps.send, { conversationId: conversation.id, media: decision.media, caption: decision.text });
    if (media.ok) {
      // Messenger has no caption under a picture/video: the text follows as its own message.
      if (media.captionAsText) return { decision, sent: await sendReply(db, deps.send, { conversationId: conversation.id, text: media.captionAsText, sender: "bot" }) };
      return { decision, sent: { ok: true, messageId: media.messageId } };
    }
    // Nothing went out because the file is gone: still answer with the text. Any other failure is
    // recorded on the message; a text on top could reach the customer twice.
    if (!media.fileMissing) return { decision, sent: { ok: false, code: "send_failed", error: media.error } };
  }

  const sent = await sendReply(db, deps.send, { conversationId: conversation.id, text: decision.text, sender: "bot" });
  return { decision, sent };
}

async function runAi(
  db: Db,
  deps: RunDeps,
  a: {
    row: Row;
    provider: AiProvider;
    articles: { id: string; title: string; content: string }[];
    decision: Extract<Decision, { action: "ai" }>;
    automations: Automation[];
    ctx: AutomationContext;
  },
): Promise<RunResult> {
  const { row, decision, ctx } = a;
  const conversationId = row.conversation.id;
  const m = schema.messages;
  const now = ctx.now;

  const handoff = async (outcome: AiOutcome): Promise<RunResult> => {
    // A person must look at this: flag it for staff. The bot is NOT silenced: the customer's next
    // question may be one the AI can answer, and a person's own reply pauses the bot anyway.
    await markNeedsHuman(db, conversationId, { pauseBot: false });
    // The customer hears "a representative will answer" at most once a day; later questions the AI
    // cannot answer are only flagged. Saying it again (even after staff wrote) only annoys them.
    if (await noticeSentWithin(db, conversationId, decision.handoffText, HANDOFF_NOTICE_EVERY_MS, now)) return { decision, ai: outcome };
    const sent = await sendReply(db, deps.send, { conversationId, text: decision.handoffText, sender: "bot" });
    return { decision, sent, ai: outcome };
  };

  // Loop / cost guard.
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.sentByBot, true), gt(m.sentAt, new Date(now.getTime() - HOUR))));
  if (n >= decision.maxRepliesPerHour) return handoff({ kind: "rate_limited" });

  // Text messages, plus the customer's messages WhatsApp delivered without content ("unsupported"):
  // those stand in as a note, so the model knows the customer did write (e.g. a first salam).
  const recent = await db
    .select({ direction: m.direction, text: m.body, type: m.type })
    .from(m)
    .where(
      and(
        eq(m.conversationId, conversationId),
        or(isNotNull(m.body), and(eq(m.type, "unsupported"), eq(m.direction, "inbound"))),
        ne(m.type, "reaction"),
        isNull(m.deletedAt),
      ),
    )
    .orderBy(desc(m.sentAt))
    .limit(HISTORY_FOR_AI);
  const history = recent
    .reverse()
    .map((r) => ({ direction: r.direction, text: r.type === "unsupported" && !r.text ? UNSEEN_MESSAGE_FOR_AI : (r.text ?? "") }));
  // Retrieval looks only at what the customer actually wrote.
  const query = history.filter((h) => h.direction === "inbound" && h.text !== UNSEEN_MESSAGE_FOR_AI).slice(-3).map((h) => h.text).join(" ");

  const result = await answerFromKnowledge(a.provider, { articles: retrieveArticles(query, a.articles),
    history,
    botName: await getBotName(db),
    channel: row.channel.type,
    instructions: await getAiInstructions(db),
    admissionLookup: !!(await getActiveAdmission(db)),
  });

  if (result.kind === "answer") {
    const sent = await sendReply(db, deps.send, { conversationId, text: result.text, sender: "bot" });
    return { decision, sent, ai: result };
  }
  if (result.kind === "handoff") return handoff(result);

  // Provider failure: do not leave the customer unanswered without a trace. Flag it for staff
  // and fall back to the plain rules (after-hours notice / welcome) if one applies.
  await recordAiError(db, a.provider.name, result.error);
  await markNeedsHuman(db, conversationId, { pauseBot: false });
  const fallback = decideAutomation(a.automations, { ...ctx, aiAvailable: false });
  if (fallback.action !== "reply") return { decision: fallback, ai: result };
  const sent = await sendReply(db, deps.send, { conversationId, text: fallback.text, sender: "bot" });
  return { decision: fallback, sent, ai: result };
}

/** Has the bot sent this notice (handoff / voice) after the last message a person (not the bot) sent here? */
async function noticeAlreadySent(db: Db, conversationId: string, text: string): Promise<boolean> {
  const m = schema.messages;
  const [lastHandoff] = await db
    .select({ at: m.sentAt })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "outbound"), eq(m.sentByBot, true), eq(m.body, text), ne(m.status, "failed")))
    .orderBy(desc(m.sentAt))
    .limit(1);
  if (!lastHandoff) return false;
  const [lastPerson] = await db
    .select({ at: m.sentAt })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "outbound"), eq(m.sentByBot, false), ne(m.type, "reaction"), gt(m.sentAt, lastHandoff.at)))
    .limit(1);
  return !lastPerson;
}

/** Has the bot sent this notice in the last `withinMs`? */
async function noticeSentWithin(db: Db, conversationId: string, text: string, withinMs: number, now: Date): Promise<boolean> {
  const m = schema.messages;
  const [row] = await db
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), eq(m.direction, "outbound"), eq(m.sentByBot, true), eq(m.body, text), ne(m.status, "failed"), gt(m.sentAt, new Date(now.getTime() - withinMs))))
    .limit(1);
  return !!row;
}

/** The customer's phone number from their WhatsApp identity (digits), or null when only a username/BSUID is known. */
async function whatsappNumberOf(db: Db, identityId: string): Promise<string | null> {
  const [r] = await db.select({ externalId: schema.contactIdentities.externalId }).from(schema.contactIdentities).where(eq(schema.contactIdentities.id, identityId)).limit(1);
  return r && /^\d{10,15}$/.test(r.externalId) ? r.externalId : null;
}

async function markNeedsHuman(db: Db, conversationId: string, opts: { pauseBot: boolean }) {
  const c = schema.conversations;
  const [before] = await db.select({ needsHuman: c.needsHuman }).from(c).where(eq(c.id, conversationId)).limit(1);
  await db
    .update(c)
    .set({ needsHuman: true, status: "open", ...(opts.pauseBot ? { botPaused: true } : {}) })
    .where(eq(c.id, conversationId));
  // Alert staff only the first time; a conversation already waiting for a person does not ring again.
  publishInboxEvent({ type: "conversation", conversationId, ...(before && !before.needsHuman ? { needsHuman: true as const } : {}) });
}

function baseCtx(row: Row, inboundCount: number, previousActivityAt: Date | null, lastBotReplyAt: Date | null, deps: RunDeps, aiAvailable: boolean, holidays: Holiday[] = []): AutomationContext {
  return {
    channel: { id: row.channel.id, botEnabled: row.channel.botEnabled, afterHoursOnly: row.channel.botAfterHoursOnly },
    conversation: { botPaused: row.conversation.botPaused },
    message: { direction: row.message.direction, source: row.message.source, type: row.message.type, text: row.message.body },
    inboundCount,
    previousActivityAt,
    lastBotReplyAt,
    now: deps.now?.() ?? new Date(),
    office: deps.office ?? officeHoursFromEnv(),
    aiAvailable,
    holidays,
  };
}

/** Runs automations for newly stored customer messages. Never throws: a bot failure must not affect anything else. */
export async function processNewInbound(db: Db, deps: RunDeps, list: NewInbound[], log: (msg: string, err?: unknown) => void = () => {}) {
  for (const target of list) {
    try {
      const r = await runAutomationForMessage(db, deps, target);
      if ("sent" in r && r.sent && !r.sent.ok) log(`automation reply not sent (${r.sent.code}): ${r.sent.error}`);
      if ("ai" in r && r.ai?.kind === "error") log(`AI failed: ${r.ai.error}`);
      if ("deferUntil" in r && r.deferUntil) {
        // Come back when the wait is over ("automation" = AUTOMATION_QUEUE, named here to avoid an import cycle).
        await enqueue(db, "automation", target, { runAt: r.deferUntil });
        continue;
      }
    } catch (err) {
      log("automation failed", err);
    }
    try {
      // The broadcast question waits until the conversation is quiet ("consent" = CONSENT_QUEUE).
      await enqueue(db, "consent", target);
    } catch (err) {
      log("consent question not queued", err);
    }
  }
}
