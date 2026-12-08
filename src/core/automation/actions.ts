"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/core/auth/dal";
import { db } from "@/db";
import { setBotName } from "./bot-name";
import { setHumanWaitMinutes } from "./bot-resume";
import { addKeywordRule, deleteAutomation, saveConsentAutomation, saveSimpleAutomation, setAutomationEnabled, setBotMode, updateKeywordRule } from "./admin";
import type { KeywordMedia } from "./config";
import { storeKeywordFile } from "./keyword-media";
import { setVoiceReplySettings } from "./voice";

// All automation settings are admin-only; every action re-checks the role.

const id = z.uuid();
const done = () => revalidatePath("/settings/automations");

export async function saveSimpleAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  const kind = z.enum(["welcome", "office_hours"]).safeParse(formData.get("kind"));
  if (!kind.success) return;
  await saveSimpleAutomation(db, kind.data, String(formData.get("text") ?? ""), formData.get("enabled") === "on");
  done();
}

/** Shows a keyword-form problem on the page (the page only displays messages it knows). */
function keywordFailed(error: string): never {
  redirect(`/settings/automations?tab=keywords&kwerr=${encodeURIComponent(error)}`);
}

/** The attached picture/video, stored; undefined when no file was chosen. */
async function attachedMedia(formData: FormData): Promise<KeywordMedia | undefined> {
  const f = formData.get("file");
  if (!(f instanceof File) || f.size === 0) return undefined;
  const stored = await storeKeywordFile({ bytes: new Uint8Array(await f.arrayBuffer()), mimeType: f.type, fileName: f.name });
  if (!stored.ok) keywordFailed(stored.error);
  return stored.media;
}

export async function addKeywordAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  const match = z.enum(["contains", "exact"]).catch("contains").parse(formData.get("match"));
  const media = await attachedMedia(formData);
  const r = await addKeywordRule(db, {
    name: String(formData.get("name") ?? ""),
    keywordsCsv: String(formData.get("keywords") ?? ""),
    reply: String(formData.get("reply") ?? ""),
    match,
    media,
  });
  done();
  if (!r.ok) keywordFailed(r.error);
  redirect("/settings/automations?tab=keywords"); // also clears an earlier error from the URL
}

export async function updateKeywordAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  const i = id.safeParse(formData.get("id"));
  if (!i.success) return;
  const match = z.enum(["contains", "exact"]).catch("contains").parse(formData.get("match"));
  const media = formData.get("removeMedia") === "on" ? null : await attachedMedia(formData);
  const r = await updateKeywordRule(db, i.data, {
    keywordsCsv: String(formData.get("keywords") ?? ""),
    reply: String(formData.get("reply") ?? ""),
    match,
    media,
  });
  done();
  if (!r.ok) keywordFailed(r.error);
  redirect("/settings/automations?tab=keywords"); // also clears an earlier error from the URL
}

export async function deleteAutomationAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  const i = id.safeParse(formData.get("id"));
  if (i.success) await deleteAutomation(db, i.data);
  done();
}

export async function toggleAutomationAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  const i = id.safeParse(formData.get("id"));
  if (i.success) await setAutomationEnabled(db, i.data, formData.get("enabled") === "true");
  done();
}

/** Every channel's bot mode from one form: fields named mode:<channelId>. */
export async function setBotModesAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("mode:")) continue;
    const i = id.safeParse(key.slice(5));
    if (i.success) await setBotMode(db, i.data, String(value));
  }
  done();
}

/** The bot's name and the wait for a person, saved together. */
export async function setBotPreferencesAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  await setBotName(db, formData.get("name"));
  await setHumanWaitMinutes(db, formData.get("minutes"));
  done();
}

export async function saveConsentAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  await saveConsentAutomation(db, {
    text: String(formData.get("text") ?? ""),
    yes: String(formData.get("yes") ?? ""),
    no: String(formData.get("no") ?? ""),
    header: String(formData.get("header") ?? ""),
    footer: String(formData.get("footer") ?? ""),
    yesReply: String(formData.get("yesReply") ?? ""),
    noReply: String(formData.get("noReply") ?? ""),
    delayMinutes: Number(formData.get("delayMinutes") ?? ""),
    enabled: formData.get("enabled") === "on",
  });
  done();
}

export async function setVoiceReplyAction(formData: FormData): Promise<void> {
  await requireRole("admin");
  await setVoiceReplySettings(db, { enabled: formData.get("enabled") === "on", text: formData.get("text") });
  done();
}

