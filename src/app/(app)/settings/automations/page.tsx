import Link from "next/link";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { Bot, ChevronRight, Film, Hand, ImageIcon, KeyRound, Moon } from "lucide-react";
import type { ReactNode } from "react";
import { requireRole } from "@/core/auth/dal";
import { addKeywordAction, deleteAutomationAction, updateKeywordAction, saveConsentAction, saveSimpleAction, setBotModeAction, setBotNameAction, setHumanWaitAction, setVoiceReplyAction, toggleAutomationAction } from "@/core/automation/actions";
import { getVoiceReplySettings, MAX_VOICE_REPLY_CHARS } from "@/core/automation/voice";
import { botModeOf, type BotMode } from "@/core/automation/bot-mode";
import { getBotName, MAX_BOT_NAME_CHARS } from "@/core/automation/bot-name";
import { getHumanWaitMinutes, MAX_HUMAN_WAIT_MINUTES } from "@/core/automation/bot-resume";
import { consentConfig, MAX_CONSENT_DELAY_MINUTES, parseAutomation, type KeywordMedia } from "@/core/automation/config";
import { officeHoursFromEnv } from "@/core/automation/office-hours";
import { KEYWORD_FORM_ERRORS } from "@/core/automation/keyword-media";
import { db } from "@/db";
import { automations, channels } from "@/db/schema";
import { Alert, Badge, Card, ChannelBadge, EmptyState, Field, PageHeader, PageShell, StatCard, buttonClass, cn, fieldClass } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n";

export const metadata = { title: "Automation — Saimum CRM" };

export default function AutomationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

const FILE_ACCEPT = "image/jpeg,image/png,video/mp4";

function MediaLine({ media, t }: { media: KeywordMedia; t: TFn }) {
  const video = media.mimeType === "video/mp4";
  const Icon = video ? Film : ImageIcon;
  return (
    <p className="flex min-w-0 items-center gap-2 text-xs text-muted">
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 truncate">{video ? t("ভিডিও") : t("ছবি")}: {media.fileName}</span>
      <span className="shrink-0">({media.sizeBytes >= 1024 * 1024 ? `${(media.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(media.sizeBytes / 1024))} KB`})</span>
    </p>
  );
}

const btn = buttonClass("secondary", "sm");

const MODE_TONE: Record<BotMode, "neutral" | "info" | "success"> = { off: "neutral", after_hours: "info", always: "success" };

function modeLabel(mode: BotMode, t: TFn): string {
  return mode === "off" ? t("বন্ধ আছে") : mode === "after_hours" ? t("শুধু অফিস বন্ধের সময়") : t("সবসময় চালু");
}

/** One card per message type (welcome / after-hours): the text, an on/off box and Save. */
function MessageCard({ title, hint, kind, text, enabled, saved, t, children }: { title: string; hint: ReactNode; kind: "welcome" | "office_hours"; text: string; enabled: boolean; saved: boolean; t: TFn; children?: ReactNode }) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">{title}</h2>
        {saved ? <Badge tone={enabled ? "success" : "neutral"}>{enabled ? t("চালু") : t("বন্ধ আছে")}</Badge> : <Badge tone="warning">{t("এখনো লেখা হয়নি")}</Badge>}
      </div>
      <p className="text-sm text-muted">{hint}</p>
      {children}
      {/* key: React resets the form after the action, so remount when the saved text changes */}
      <form key={`${text}|${enabled}`} action={saveSimpleAction} className="space-y-3">
        <input type="hidden" name="kind" value={kind} />
        <textarea name="text" rows={3} maxLength={1000} required defaultValue={text} aria-label={title} className={fieldClass} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4" /> {t("চালু")}
        </label>
        <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
      </form>
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("admin");
  const kwErrRaw = (await searchParams).kwerr;
  const kwErr = typeof kwErrRaw === "string" && KEYWORD_FORM_ERRORS.includes(kwErrRaw) ? kwErrRaw : null;
  const { t, num } = await getT();
  const [chs, rows] = await Promise.all([
    db.select().from(channels).orderBy(asc(channels.createdAt)),
    db.select().from(automations).orderBy(asc(automations.priority)),
  ]);
  const parsed = rows.map((r) => ({ row: r, a: parseAutomation({ id: r.id, kind: r.kind, priority: r.priority, channelId: r.channelId, config: r.config }) }));
  const welcome = parsed.find((p) => p.a?.kind === "welcome" && p.row.channelId === null);
  const office = parsed.find((p) => p.a?.kind === "office_hours" && p.row.channelId === null);
  const keywords = parsed.filter((p) => p.a?.kind === "keyword");
  const consentRow = parsed.find((p) => p.a?.kind === "consent" && p.row.channelId === null);
  const consent = consentRow?.a?.kind === "consent" ? consentRow.a.config : consentConfig.parse({});
  const consentOn = !!consentRow?.row.enabled;
  const waitMinutes = await getHumanWaitMinutes(db);
  const voice = await getVoiceReplySettings(db);
  const botName = await getBotName(db);
  const hours = officeHoursFromEnv();
  const textOf = (p: typeof welcome) => (p?.a && "text" in p.a.config ? p.a.config.text : "");

  const order = [t("Keyword"), t("AI"), t("ছুটির বার্তা"), t("অফিস সময়ের বাইরে"), t("স্বাগত মেসেজ")];

  return (
    <PageShell>
      <PageHeader title={t("অটোমেশন")} description={t("bot গ্রাহকের মেসেজে কখন কী উত্তর দেবে, এখানে ঠিক করুন।")} />

      <section aria-label={t("মূল সংখ্যা")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<Bot className="size-5" />} label={t("bot চালু চ্যানেল")} value={num(chs.filter((c) => c.botEnabled).length)} hint={t("মোট {n}টির মধ্যে", { n: num(chs.length) })} tone={chs.some((c) => c.botEnabled) ? "success" : undefined} />
        <StatCard icon={<Hand className="size-5" />} label={t("স্বাগত মেসেজ")} value={welcome?.row.enabled ? t("চালু") : t("বন্ধ আছে")} tone={welcome?.row.enabled ? "success" : undefined} />
        <StatCard icon={<Moon className="size-5" />} label={t("অফিস সময়ের বাইরে")} value={office?.row.enabled ? t("চালু") : t("বন্ধ আছে")} tone={office?.row.enabled ? "success" : undefined} />
        <StatCard icon={<KeyRound className="size-5" />} label={t("চালু keyword নিয়ম")} value={num(keywords.filter((k) => k.row.enabled).length)} hint={t("মোট {n}টির মধ্যে", { n: num(keywords.length) })} />
      </section>

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="text-base font-bold">{t("উত্তরের ক্রম")}</h2>
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm font-semibold">
          {order.map((label, i) => (
            <li key={label} className="inline-flex items-center gap-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-brand">
                <span aria-hidden className="text-xs opacity-70">{num(i + 1)}</span>
                {label}
              </span>
              {i < order.length - 1 && <ChevronRight aria-hidden className="size-4 text-muted" />}
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted">{t("bot প্রতি মেসেজে একটাই উত্তর দেয়; ওপরের নিয়ম আগে মিললে নিচেরগুলো যায় না। মানুষ উত্তর দিলে ওই কথোপকথনে bot থেমে যায়; গ্রাহক আবার লিখলে কয়েক মিনিট অপেক্ষা করে, কেউ উত্তর না দিলে bot আবার উত্তর দেয় (নিচে মিনিট ঠিক করুন)।")}</p>
      </Card>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <Card className="space-y-4 p-4 sm:p-5">
            <h2 className="text-base font-bold">{t("Bot চালু/বন্ধ")}</h2>
            <p className="text-sm text-muted">
              {t("নতুন চ্যানেল bot বন্ধ অবস্থায় শুরু হয়। মানুষ (ফোন/পেজ ইনবক্স/CRM) উত্তর দিলে ওই কথোপকথনে bot নিজে থেকেই থেমে যায়।")}{" "}
              {t("‘শুধু অফিস বন্ধের সময়’ মানে অফিস সময়ের বাইরে ও ছুটির দিনে bot উত্তর দেয়, অফিস খোলা থাকলে শুধু মানুষ। আসল নম্বরে প্রথমে এটা চালান, কিছুদিন দেখে ‘সবসময় চালু’ করুন।")}
            </p>
            {chs.length === 0 ? (
              <p className="text-sm text-muted">{t("কোনো চ্যানেল নেই।")}</p>
            ) : (
              <ul className="space-y-2">
                {chs.map((c) => {
                  const mode = botModeOf(c);
                  return (
                    <li key={c.id} className="space-y-2 rounded-xl border border-border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <ChannelBadge type={c.type} />
                        <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                        {c.isTest && <Badge>{t("টেস্ট")}</Badge>}
                        <Badge tone={MODE_TONE[mode]}>{modeLabel(mode, t)}</Badge>
                      </div>
                      <form action={setBotModeAction} className="flex items-center gap-2">
                        <input type="hidden" name="channelId" value={c.id} />
                        {/* key: React resets the form after the action, so remount to show the new server value */}
                        <select key={mode} name="mode" defaultValue={mode} aria-label={t("bot-এর মোড")} className={cn(fieldClass, "min-h-10 min-w-0 flex-1 py-1")}>
                          <option value="off">{t("বন্ধ আছে")}</option>
                          <option value="after_hours">{t("শুধু অফিস বন্ধের সময়")}</option>
                          <option value="always">{t("সবসময় চালু")}</option>
                        </select>
                        <button type="submit" className={buttonClass("secondary", "md")}>{t("সেট")}</button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}
            <form key={botName} action={setBotNameAction} className="space-y-2 border-t border-border pt-4">
              <Field label={t("bot-এর নাম")} hint={t("bot-এর মেসেজের ওপরে ইনবক্সে দেখায়, আর AI গ্রাহককে এই নামে নিজের পরিচয় দেয়।")}>
                <div className="flex max-w-md items-center gap-2">
                  <input name="name" required maxLength={MAX_BOT_NAME_CHARS} defaultValue={botName} className={cn(fieldClass, "min-h-10 min-w-0 flex-1 py-1")} />
                  <button type="submit" className={buttonClass("secondary", "md")}>{t("সংরক্ষণ")}</button>
                </div>
              </Field>
            </form>
            <form key={waitMinutes} action={setHumanWaitAction} className="space-y-2 border-t border-border pt-4">
              <Field
                label={t("মানুষের জন্য অপেক্ষা (মিনিট)")}
                hint={t("গ্রাহক লিখলে AI এবং মানুষের হাতে থাকা কথোপকথনে bot এত মিনিট অপেক্ষা করে। এর মধ্যে কেউ উত্তর দিলে bot চুপ থাকে; কেউ না দিলে bot উত্তর দেয়। ০ দিলে অপেক্ষা নেই। ‘মানুষ দরকার’ চিহ্নিত কথোপকথনে bot চালু হয় না।")}
              >
                <div className="flex max-w-56 items-center gap-2">
                  <input name="minutes" type="number" inputMode="numeric" min={0} max={MAX_HUMAN_WAIT_MINUTES} step={1} required defaultValue={waitMinutes} className={cn(fieldClass, "min-h-10 py-1")} />
                  <button type="submit" className={buttonClass("secondary", "md")}>{t("সংরক্ষণ")}</button>
                </div>
              </Field>
            </form>
          </Card>

          <MessageCard
            kind="welcome"
            title={t("স্বাগত মেসেজ")}
            hint={t("নতুন গ্রাহকের প্রথম মেসেজে, বা অনেকদিন পর ফিরে এলে (৭২ ঘণ্টা)।")}
            text={textOf(welcome)}
            enabled={welcome?.row.enabled ?? true}
            saved={!!welcome}
            t={t}
          />

          <MessageCard
            kind="office_hours"
            title={t("অফিস সময়ের বাইরে")}
            hint={t("অফিস সময়: {open}–{close} ({tz})। এর বাইরে এই মেসেজ যায় (১২ ঘণ্টায় একবার)।", { open: hours.open, close: hours.close, tz: hours.tz })}
            text={textOf(office)}
            enabled={office?.row.enabled ?? true}
            saved={!!office}
            t={t}
          >
            <p className="text-sm text-muted">
              {t("ছুটির দিনের আলাদা বার্তা")}{" "}
              <Link href="/settings/holidays" className="font-semibold text-brand hover:underline">{t("ছুটির দিন")}</Link> {t("পেজে।")}
            </p>
          </MessageCard>

          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold">{t("ভয়েস মেসেজ পেলে")}</h2>
              <Badge tone={voice.enabled ? "success" : "neutral"}>{voice.enabled ? t("চালু") : t("বন্ধ আছে")}</Badge>
            </div>
            <p className="text-sm text-muted">
              {t("AI ভয়েস শুনতে পারে না। গ্রাহক ভয়েস পাঠালে চ্যাটে “মানুষ দরকার” চিহ্ন বসে, আর মানুষের জন্য অপেক্ষার সময়ের মধ্যে কেউ উত্তর না দিলে গ্রাহক এই বার্তা পান; পরপর কয়েকটা ভয়েসে একবারই, যতক্ষণ না কেউ উত্তর দেন। স্বাগত ও অফিস-সময়ের নোটিসের বদলে এটাই যায়।")}
            </p>
            <form key={JSON.stringify(voice)} action={setVoiceReplyAction} className="space-y-3">
              <Field label={t("গ্রাহককে যে বার্তা যাবে")}>
                <textarea name="text" rows={3} maxLength={MAX_VOICE_REPLY_CHARS} required defaultValue={voice.text} className={fieldClass} />
              </Field>
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="enabled" defaultChecked={voice.enabled} className="size-4" /> {t("চালু")}
              </label>
              <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
            </form>
          </Card>

          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold">{t("Broadcast-এর সম্মতি চাওয়া")}</h2>
              <Badge tone={consentOn ? "success" : "neutral"}>{consentOn ? t("চালু") : t("বন্ধ আছে")}</Badge>
            </div>
            <p className="text-sm text-muted">
              {t("WhatsApp-এ কথোপকথন থেমে গেলে (গ্রাহকের শেষ মেসেজের নির্দিষ্ট মিনিট পরে) একবার দুটো বোতামসহ এই প্রশ্ন যায়; গ্রাহক মানুষের অপেক্ষায় থাকলে বা কেউ কথা বলতে থাকলে যায় না। “হ্যাঁ” চাপলে broadcast তালিকায় আসেন, “না” চাপলে আসেন না, আর দুটোতেই নিচের উত্তর যায়; আর কখনো জিজ্ঞেস করা হয় না। bot বন্ধ থাকলেও এটা চলে, খরচ নেই।")}
            </p>
            {/* key: React resets the form after the action, so remount when the saved values change */}
            <form key={JSON.stringify([consent, consentOn])} action={saveConsentAction} className="space-y-3">
              <Field label={t("শিরোনাম (ঐচ্ছিক, সর্বোচ্চ ৬০ অক্ষর)")}>
                <input name="header" maxLength={60} defaultValue={consent.header} className={fieldClass} />
              </Field>
              <Field label={t("প্রশ্ন")}>
                <textarea name="text" rows={3} maxLength={1000} required defaultValue={consent.text} className={fieldClass} />
              </Field>
              <Field label={t("নিচের ছোট লেখা (ঐচ্ছিক, সর্বোচ্চ ৬০ অক্ষর)")}>
                <input name="footer" maxLength={60} defaultValue={consent.footer} className={fieldClass} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("“হ্যাঁ” বোতাম (সর্বোচ্চ ২০ অক্ষর)")}>
                  <input name="yes" maxLength={20} required defaultValue={consent.yes} className={fieldClass} />
                </Field>
                <Field label={t("“না” বোতাম (সর্বোচ্চ ২০ অক্ষর)")}>
                  <input name="no" maxLength={20} required defaultValue={consent.no} className={fieldClass} />
                </Field>
              </div>
              <Field label={t("“হ্যাঁ” চাপলে উত্তর")}>
                <textarea name="yesReply" rows={2} maxLength={1000} required defaultValue={consent.yesReply} className={fieldClass} />
              </Field>
              <Field label={t("“না” চাপলে উত্তর")}>
                <textarea name="noReply" rows={2} maxLength={1000} required defaultValue={consent.noReply} className={fieldClass} />
              </Field>
              <Field label={t("কথোপকথন থামার কত মিনিট পরে জিজ্ঞেস করবে")}>
                <input name="delayMinutes" type="number" min={0} max={MAX_CONSENT_DELAY_MINUTES} required defaultValue={consent.delayMinutes} className={fieldClass} />
              </Field>
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="enabled" defaultChecked={consentOn} className="size-4" /> {t("চালু")}
              </label>
              <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
            </form>
          </Card>
        </div>

        <Card id="keywords" className="min-w-0 scroll-mt-4 space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold">{t("Keyword উত্তর")}</h2>
            <Badge>{t("{n}টি নিয়ম", { n: num(keywords.length) })}</Badge>
          </div>
          <p className="text-sm text-muted">
            {t("গ্রাহকের মেসেজে keyword থাকলে এই উত্তর যায় (বাংলা ও ইংরেজি সংখ্যা সমান ধরা হয়: ১ = 1)। মেনুর জন্য একটা নিয়মে keyword menu, মেনু দিয়ে অপশনের তালিকা লিখুন।")}
          </p>

          <p className="text-sm text-muted">{t("উত্তরের সাথে একটা ছবি (JPEG/PNG, ৫ MB পর্যন্ত) বা ভিডিও (MP4, ১৬ MB পর্যন্ত) দিতে পারেন; উত্তরের লেখা তার নিচে যায়। লেখায় লিংক দিলে WhatsApp-এ লিংকের প্রিভিউ দেখায়।")}</p>
          {kwErr && <Alert tone="danger">{t(kwErr)}</Alert>}

          {keywords.length === 0 ? (
            <EmptyState title={t("কোনো keyword নিয়ম নেই।")} hint={t("নিচের ফর্ম থেকে প্রথমটা যোগ করুন।")} />
          ) : (
            <ul className="space-y-3">
              {keywords.map(({ row, a }) =>
                a?.kind === "keyword" ? (
                  <li key={row.id} className={cn("space-y-3 rounded-xl border border-border p-3.5 text-sm", !row.enabled && "opacity-60")}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {a.config.keywords.map((k) => (
                        <span key={k} className="rounded-full bg-surface-2 px-2.5 py-0.5 font-mono text-xs font-semibold">{k}</span>
                      ))}
                      <Badge tone="info" className="ml-auto">{a.config.match === "exact" ? t("পুরো মেসেজ মিললে") : t("মেসেজে থাকলে")}</Badge>
                      {!row.enabled && <Badge tone="warning">{t("বন্ধ করা")}</Badge>}
                    </div>
                    <p className="whitespace-pre-wrap rounded-lg bg-surface-2/60 p-3">{a.config.reply}</p>
                    {a.config.media && <MediaLine media={a.config.media} t={t} />}
                    <details className="group rounded-lg border border-border">
                      <summary className="cursor-pointer select-none px-3 py-2 font-semibold">{t("সম্পাদনা")}</summary>
                      <form key={JSON.stringify(a.config)} action={updateKeywordAction} className="space-y-3 border-t border-border p-3">
                        <input type="hidden" name="id" value={row.id} />
                        <Field label={t("Keyword")}>
                          <input name="keywords" required defaultValue={a.config.keywords.join(", ")} className={fieldClass} />
                        </Field>
                        <Field label={t("উত্তর")}>
                          <textarea name="reply" rows={4} maxLength={1000} required defaultValue={a.config.reply} className={fieldClass} />
                        </Field>
                        <Field label={t("কখন মিলবে")}>
                          <select name="match" defaultValue={a.config.match} className={fieldClass}>
                            <option value="contains">{t("মেসেজে keyword থাকলে")}</option>
                            <option value="exact">{t("পুরো মেসেজ keyword-এর সমান হলে")}</option>
                          </select>
                        </Field>
                        <Field label={a.config.media ? t("ছবি/ভিডিও বদলান") : t("ছবি বা ভিডিও (ঐচ্ছিক)")}>
                          <input name="file" type="file" accept={FILE_ACCEPT} className={cn(fieldClass, "py-1.5")} />
                        </Field>
                        {a.config.media && (
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="removeMedia" className="size-4" /> {t("ছবি/ভিডিও সরিয়ে দিন")}
                          </label>
                        )}
                        <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
                      </form>
                    </details>
                    <div className="flex flex-wrap gap-2">
                      <form action={toggleAutomationAction}>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="enabled" value={String(!row.enabled)} />
                        <button type="submit" className={btn}>{row.enabled ? t("বন্ধ করুন") : t("চালু করুন")}</button>
                      </form>
                      <form action={deleteAutomationAction}>
                        <input type="hidden" name="id" value={row.id} />
                        <button type="submit" className={cn(btn, "text-danger")}>{t("মুছুন")}</button>
                      </form>
                    </div>
                  </li>
                ) : null,
              )}
            </ul>
          )}

          <form action={addKeywordAction} className="space-y-3 rounded-xl border border-dashed border-border-strong bg-surface-2/40 p-4">
            <h3 className="text-sm font-bold">{t("নতুন নিয়ম")}</h3>
            <Field label={t("Keyword")}>
              <input name="keywords" required placeholder={t("Keyword (কমা দিয়ে আলাদা): 1, মূল্য, price")} className={fieldClass} />
            </Field>
            <Field label={t("উত্তর")}>
              <textarea name="reply" rows={3} maxLength={1000} required className={fieldClass} />
            </Field>
            <Field label={t("কখন মিলবে")}>
              <select name="match" defaultValue="contains" className={fieldClass}>
                <option value="contains">{t("মেসেজে keyword থাকলে")}</option>
                <option value="exact">{t("পুরো মেসেজ keyword-এর সমান হলে")}</option>
              </select>
            </Field>
            <Field label={t("ছবি বা ভিডিও (ঐচ্ছিক)")}>
              <input name="file" type="file" accept={FILE_ACCEPT} className={cn(fieldClass, "py-1.5")} />
            </Field>
            <button type="submit" className={buttonClass("primary", "md")}>{t("যোগ করুন")}</button>
          </form>
        </Card>
      </div>
    </PageShell>
  );
}
