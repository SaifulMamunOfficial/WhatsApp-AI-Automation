import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { getAdapter } from "@/channels/registry";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { runAutomationForMessage, type RunDeps } from "@/core/automation/run";
import { askConsentIfDue, type ConsentDeps } from "@/core/automation/consent";
import type { Db } from "@/core/inbox/ingest";
import { downloadAndNotify } from "@/core/media/notify";
import { refreshMessengerProfile, type ProfileDeps } from "@/core/contacts/profile";
import { enqueue, type Handlers } from "./queue";

// What the worker does for each kind of job. A handler that THROWS is retried by the queue
// (after a growing delay); one that returns normally is finished.

export const AUTOMATION_QUEUE = "automation";
export const MEDIA_QUEUE = "media";
export const PROFILE_QUEUE = "profile";
export const CONSENT_QUEUE = "consent";

const automationPayload = z.object({ conversationId: z.uuid(), messageExternalId: z.string().min(1) });
const mediaPayload = z.object({ mediaId: z.uuid() });
const profilePayload = z.object({ identityId: z.uuid() });

/**
 * True when the bot already answered this customer message. A job that crashed after sending the
 * reply but before being marked done runs again; this stops the customer getting the reply twice.
 */
export async function botAlreadyReplied(db: Db, conversationId: string, messageExternalId: string): Promise<boolean> {
  const m = schema.messages;
  const [msg] = await db.select({ sentAt: m.sentAt }).from(m).where(and(eq(m.conversationId, conversationId), eq(m.externalId, messageExternalId))).limit(1);
  if (!msg) return false;
  const [reply] = await db.select({ id: m.id }).from(m).where(and(eq(m.conversationId, conversationId), eq(m.sentByBot, true), gte(m.sentAt, msg.sentAt))).limit(1);
  return !!reply;
}

export function automationHandler(database: Db = db, deps: RunDeps = { send: { adapterFor: getAdapter } }, log: (msg: string, err?: unknown) => void = (m, e) => console.error(`[automation] ${m}`, e)) {
  return async (payload: unknown): Promise<void> => {
    const p = automationPayload.safeParse(payload);
    if (!p.success) return; // malformed: retrying cannot fix it
    if (!(await botAlreadyReplied(database, p.data.conversationId, p.data.messageExternalId))) {
      // A thrown error here (database trouble, a crash) is retried. A reply that Meta refuses is not:
      // that is recorded on the message itself and retrying a send could double-reply.
      const r = await runAutomationForMessage(database, deps, p.data);
      if ("sent" in r && r.sent && !r.sent.ok) log(`automation reply not sent (${r.sent.code}): ${r.sent.error}`);
      if ("ai" in r && r.ai?.kind === "error") log(`AI failed: ${r.ai.error}`);
      // Waiting for a person: look at this message again when the wait is over (consent waits too).
      if ("deferUntil" in r && r.deferUntil) {
        await enqueue(database, AUTOMATION_QUEUE, p.data, { runAt: r.deferUntil });
        return;
      }
    }
    // Later, once the conversation has gone quiet: ask whether they want broadcasts.
    await enqueue(database, CONSENT_QUEUE, p.data);
  };
}

/** The one-time broadcast question; comes back later while the conversation is not yet quiet. */
export function consentHandler(database: Db = db, deps: ConsentDeps = {}, log: (msg: string, err?: unknown) => void = (m, e) => console.error(`[consent] ${m}`, e)) {
  return async (payload: unknown): Promise<void> => {
    const p = automationPayload.safeParse(payload);
    if (!p.success) return;
    // Claims the contact before sending, so a retry never asks twice.
    const r = await askConsentIfDue(database, deps, p.data);
    if (!r.asked && r.reason === "not_yet") await enqueue(database, CONSENT_QUEUE, p.data, { runAt: r.dueAt });
    if (!r.asked && r.reason === "send_failed") log(`consent question not sent: ${r.error}`);
  };
}

export function mediaHandler(download: (mediaId: string) => Promise<"ready" | "failed" | "skipped"> = downloadAndNotify) {
  return async (payload: unknown): Promise<void> => {
    const p = mediaPayload.safeParse(payload);
    if (!p.success) return;
    // "failed" is usually a temporary network problem: throw so the queue tries again later.
    // After the last attempt the file stays marked failed and staff can press "Try again".
    if ((await download(p.data.mediaId)) === "failed") throw new Error("media download failed");
  };
}

/** Messenger name + picture lookup. Meta refusing is final (tried again a week later); network trouble throws and is retried. */
export function profileHandler(database: Db = db, deps: ProfileDeps = {}) {
  return async (payload: unknown): Promise<void> => {
    const p = profilePayload.safeParse(payload);
    if (!p.success) return;
    await refreshMessengerProfile(database, deps, p.data.identityId);
  };
}

export function defaultHandlers(): Handlers {
  return { [AUTOMATION_QUEUE]: automationHandler(), [MEDIA_QUEUE]: mediaHandler(), [PROFILE_QUEUE]: profileHandler(), [CONSENT_QUEUE]: consentHandler() };
}
