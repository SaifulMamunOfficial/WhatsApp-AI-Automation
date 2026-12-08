import Link from "next/link";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { Bot, CalendarDays, ChevronDown, ChevronRight, Film, Hand, ImageIcon, Info, KeyRound, MessageCircle, MessageSquareHeart, Mic, Moon, Pencil, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { requireRole } from "@/core/auth/dal";
import { addKeywordAction, deleteAutomationAction, updateKeywordAction, saveConsentAction, saveSimpleAction, setBotModesAction, setBotPreferencesAction, setVoiceReplyAction, toggleAutomationAction } from "@/core/automation/actions";
import { getVoiceReplySettings, MAX_VOICE_REPLY_CHARS } from "@/core/automation/voice";
import { botModeOf } from "@/core/automation/bot-mode";
import { getBotName, MAX_BOT_NAME_CHARS } from "@/core/automation/bot-name";
import { getHumanWaitMinutes, MAX_HUMAN_WAIT_MINUTES } from "@/core/automation/bot-resume";
import { consentConfig, MAX_CONSENT_DELAY_MINUTES, parseAutomation, type KeywordMedia } from "@/core/automation/config";
import { officeHoursFromEnv } from "@/core/automation/office-hours";
import { KEYWORD_FORM_ERRORS } from "@/core/automation/keyword-media";
import { db } from "@/db";
import { automations, channels } from "@/db/schema";
import { Alert, Badge, Card, EmptyState, Field, PageHeader, PageShell, StatCard, buttonClass, cn, fieldClass } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { KeywordSearch } from "./keyword-search";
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

function OnOff({ on, t }: { on: boolean; t: TFn }) {
  return <Badge tone={on ? "success" : "neutral"}>{on ? t("চালু") : t("বন্ধ আছে")}</Badge>;
}

/** An on/off switch that posts like a checkbox (name=on when checked). */
function Toggle({ name, defaultChecked, label }: { name: string; defaultChecked: boolean; label: string }) {
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
      <span
        aria-hidden
        className="relative h-6 w-11 shrink-0 rounded-full bg-border-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
      />
      {label}
    </label>
  );
}

/** The footer of every settings form: the on/off switch on the left, Save on the right. */
function SaveRow({ enabled, t }: { enabled?: boolean; t: TFn }) {
  return (
    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      {enabled !== undefined ? <Toggle name="enabled" defaultChecked={enabled} label={t("চালু")} /> : <span />}
      <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
    </div>
  );
}

/**
 * One block of the page: an icon, a title with its state, a short line under it, and the long
 * explanation folded away under "How it works", so the page reads at a glance.
 */
function Block({ id, icon, title, subtitle, status, info, t, className, children }: { id?: string; icon: ReactNode; title: string; subtitle?: ReactNode; status?: ReactNode; info?: ReactNode; t: TFn; className?: string; children: ReactNode }) {
  return (
    <Card id={id} className={cn("flex scroll-mt-20 flex-col", className)}>
      <div className="flex items-start gap-3 border-b border-border px-4 py-4 sm:px-5">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-base font-bold leading-snug">{title}</h2>
            {status}
          </div>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        {info && (
          <details className="group rounded-xl bg-surface-2/70 text-sm">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 font-semibold text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
              <Info aria-hidden className="size-4 shrink-0" />
              {t("কীভাবে কাজ করে?")}
              <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-2 px-3 pb-3 leading-relaxed text-muted">{info}</div>
          </details>
        )}
        {children}
      </div>
    </Card>
  );
}

/** A plain settings card: title and a line under it, an optional badge on the right. */
function Panel({ title, subtitle, badge, className, children }: { title: string; subtitle?: string; badge?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Card className={cn("p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold leading-snug">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
        {badge && <div className="shrink-0 whitespace-nowrap">{badge}</div>}
      </div>
      {children}
    </Card>
  );
}

const TABS = ["bot", "replies", "keywords", "consent"] as const;
type Tab = (typeof TABS)[number];

/** Welcome / after-hours: the text and an on/off switch. */
function MessageCard({ id, title, hint, icon, kind, text, enabled, saved, t, children }: { id: string; title: string; hint: ReactNode; icon: ReactNode; kind: "welcome" | "office_hours"; text: string; enabled: boolean; saved: boolean; t: TFn; children?: ReactNode }) {
  return (
    <Block id={id} icon={icon} title={title} subtitle={hint} t={t} status={saved ? <OnOff on={enabled} t={t} /> : <Badge tone="warning">{t("এখনো লেখা হয়নি")}</Badge>}>
      {children}
      {/* key: React resets the form after the action, so remount when the saved text changes */}
      <form key={`${text}|${enabled}`} action={saveSimpleAction} className="flex flex-1 flex-col gap-4">
        <input type="hidden" name="kind" value={kind} />
        <textarea name="text" rows={4} maxLength={1000} required defaultValue={text} aria-label={title} className={fieldClass} />
        <SaveRow enabled={enabled} t={t} />
      </form>
    </Block>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const kwErr = typeof sp.kwerr === "string" && KEYWORD_FORM_ERRORS.includes(sp.kwerr) ? sp.kwerr : null;
  const tab: Tab = kwErr ? "keywords" : TABS.find((x) => x === sp.tab) ?? "bot";
  const showNewRule = tab === "keywords" && sp.new === "1";
  const { t, num } = await getT();
  const [chs, rows] = await Promise.all([
    db.select().from(channels).orderBy(asc(channels.createdAt)),
    db.select().from(automations).orderBy(asc(automations.priority)),
  ]);
  const parsed = rows.map((r) => ({ row: r, a: parseAutomation({ id: r.id, kind: r.kind, priority: r.priority, channelId: r.channelId, config: r.config }) }));
  const welcome = parsed.find((p) => p.a?.kind === "welcome" && p.row.channelId === null);
  const office = parsed.find((p) => p.a?.kind === "office_hours" && p.row.channelId === null);
  const keywords = parsed.filter((p) => p.a?.kind === "keyword");
  const activeKeywords = keywords.filter((k) => k.row.enabled).length;
  const consentRow = parsed.find((p) => p.a?.kind === "consent" && p.row.channelId === null);
  const consent = consentRow?.a?.kind === "consent" ? consentRow.a.config : consentConfig.parse({});
  const consentOn = !!consentRow?.row.enabled;
  const waitMinutes = await getHumanWaitMinutes(db);
  const voice = await getVoiceReplySettings(db);
  const botName = await getBotName(db);
  const hours = officeHoursFromEnv();
  const textOf = (p: typeof welcome) => (p?.a && "text" in p.a.config ? p.a.config.text : "");
  const botOn = chs.filter((c) => c.botEnabled).length;
  const pad = (n: number) => (n < 10 ? num(0) : "") + num(n);

  const order = [t("Keyword"), t("AI"), t("ছুটির বার্তা"), t("অফিস সময়ের বাইরে"), t("স্বাগত মেসেজ")];

  const tabs: { id: Tab; label: string }[] = [
    { id: "bot", label: t("Bot সেটিংস") },
    { id: "replies", label: t("স্বয়ংক্রিয় উত্তর") },
    { id: "keywords", label: t("Keyword নিয়ম") },
    { id: "consent", label: t("Broadcast-এর সম্মতি") },
  ];

  const overview: { title: string; status: ReactNode; href: string; action: string }[] = [
    { title: t("স্বাগত মেসেজ"), status: <OnOff on={!!welcome?.row.enabled} t={t} />, href: "?tab=replies#welcome", action: t("সাজান") },
    { title: t("অফিস সময়ের বাইরে"), status: <OnOff on={!!office?.row.enabled} t={t} />, href: "?tab=replies#office", action: t("সাজান") },
    { title: t("ভয়েস মেসেজ পেলে"), status: <OnOff on={voice.enabled} t={t} />, href: "?tab=replies#voice", action: t("সাজান") },
    { title: t("Keyword উত্তর"), status: <span className="text-xs text-muted">{t("{n}টি চালু নিয়ম", { n: num(activeKeywords) })}</span>, href: "?tab=keywords", action: t("দেখুন") },
    { title: t("Broadcast-এর সম্মতি চাওয়া"), status: <OnOff on={consentOn} t={t} />, href: "?tab=consent", action: t("সাজান") },
  ];

  return (
    <PageShell>
      <PageHeader title={t("অটোমেশন")} description={t("bot গ্রাহকের মেসেজে কখন কী উত্তর দেবে, এখানে ঠিক করুন।")} />

      <section aria-label={t("মূল সংখ্যা")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<Bot className="size-5" />} label={t("bot চালু চ্যানেল")} value={num(botOn)} hint={t("মোট {n}টির মধ্যে", { n: num(chs.length) })} tone={botOn > 0 ? "success" : undefined} />
        <StatCard icon={<Hand className="size-5" />} label={t("স্বাগত মেসেজ")} value={welcome?.row.enabled ? t("চালু") : t("বন্ধ আছে")} tone={welcome?.row.enabled ? "success" : undefined} />
        <StatCard icon={<Moon className="size-5" />} label={t("অফিস সময়ের বাইরে")} value={office?.row.enabled ? t("চালু") : t("বন্ধ আছে")} tone={office?.row.enabled ? "success" : undefined} />
        <StatCard icon={<KeyRound className="size-5" />} label={t("চালু keyword নিয়ম")} value={num(activeKeywords)} hint={t("মোট {n}টির মধ্যে", { n: num(keywords.length) })} />
      </section>

      {/* How the bot picks its one reply. */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-base font-bold">{t("উত্তরের ক্রম")}</h2>
          <p className="text-xs text-muted">{t("প্রথম যে নিয়ম মেলে, শুধু সেটাই উত্তর দেয়")}</p>
        </div>
        <ol className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-2 text-sm font-semibold">
          {order.map((label, i) => (
            <li key={label} className="inline-flex items-center gap-1">
              <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-2/60 px-2.5 py-1.5">
                <span className="text-xs font-bold tabular-nums text-brand">{pad(i + 1)}</span>
                {label}
              </span>
              {i < order.length - 1 && <ChevronRight aria-hidden className="size-4 text-muted" />}
            </li>
          ))}
        </ol>
        <details className="group mt-3 text-sm">
          <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 font-semibold text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90" />
            {t("উত্তরের ক্রম কীভাবে কাজ করে")}
          </summary>
          <p className="mt-1 max-w-3xl pl-6 leading-relaxed text-muted">{t("bot প্রতি মেসেজে একটাই উত্তর দেয়; ওপরের নিয়ম আগে মিললে নিচেরগুলো যায় না। মানুষ উত্তর দিলে ওই কথোপকথনে bot থেমে যায়; গ্রাহক আবার লিখলে কয়েক মিনিট অপেক্ষা করে, কেউ উত্তর না দিলে bot আবার উত্তর দেয় (নিচে মিনিট ঠিক করুন)।")}</p>
        </details>
      </Card>

      {/* Tabs: plain links, so each tab is a server render and survives a form post. */}
      <nav aria-label={t("অটোমেশন")} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 no-scrollbar">
        {tabs.map((x) => (
          <Link
            key={x.id}
            href={`?tab=${x.id}`}
            scroll={false}
            aria-current={tab === x.id ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-semibold transition-colors",
              tab === x.id ? "border-brand text-brand" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {x.label}
          </Link>
        ))}
      </nav>

      {/* ---- Bot settings ---- */}
      {tab === "bot" && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <Panel
              title={t("চ্যানেলে bot")}
              subtitle={t("কোন চ্যানেলে bot উত্তর দেবে, ঠিক করুন।")}
              badge={<Badge tone={botOn > 0 ? "success" : "neutral"}>{t("{n}টি চালু", { n: num(botOn) })}</Badge>}
            >
              {chs.length === 0 ? (
                <p className="pt-4 text-sm text-muted">{t("কোনো চ্যানেল নেই।")}</p>
              ) : (
                // key: React resets the form after the action, so remount to show the new server values
                <form key={chs.map((c) => botModeOf(c)).join()} action={setBotModesAction}>
                  <ul className="divide-y divide-border">
                    {chs.map((c) => {
                      const mode = botModeOf(c);
                      const wa = c.type === "whatsapp";
                      return (
                        <li key={c.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-4">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", wa ? "bg-whatsapp-soft text-whatsapp" : "bg-messenger-soft text-messenger")}>
                              <MessageCircle className="size-5" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{c.name}</p>
                              <p className="text-xs text-muted">
                                {wa ? "WhatsApp" : "Messenger"}
                                {c.isTest && <> · {t("টেস্ট")}</>}
                              </p>
                            </div>
                          </div>
                          <select name={`mode:${c.id}`} defaultValue={mode} aria-label={t("{name}-এ bot-এর মোড", { name: c.name })} className={cn(fieldClass, "min-h-11 sm:w-56")}>
                            <option value="off">{t("বন্ধ আছে")}</option>
                            <option value="after_hours">{t("শুধু অফিস বন্ধের সময়")}</option>
                            <option value="always">{t("সবসময় চালু")}</option>
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex justify-end border-t border-border pt-4">
                    <button type="submit" className={buttonClass("primary", "md")}>{t("চ্যানেলের সেটিং সংরক্ষণ")}</button>
                  </div>
                </form>
              )}
            </Panel>

            <Panel title={t("Bot-এর পরিচয় ও মানুষের হাতে দেওয়া")} subtitle={t("bot কোন নামে দেখাবে, আর মানুষের জন্য কতক্ষণ অপেক্ষা করবে।")}>
              <form key={`${botName}|${waitMinutes}`} action={setBotPreferencesAction} className="flex flex-col gap-4 pt-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label={t("bot-এর নাম")} hint={t("bot-এর মেসেজের ওপরে ইনবক্সে দেখায়, আর AI গ্রাহককে এই নামে নিজের পরিচয় দেয়।")}>
                    <input name="name" required maxLength={MAX_BOT_NAME_CHARS} defaultValue={botName} className={fieldClass} />
                  </Field>
                  <Field label={t("মানুষের জন্য অপেক্ষা (মিনিট)")} hint={t("গ্রাহক লিখলে bot এত মিনিট অপেক্ষা করে; এর মধ্যে কেউ উত্তর দিলে bot চুপ থাকে। ০ দিলে অপেক্ষা নেই।")}>
                    <input name="minutes" type="number" inputMode="numeric" min={0} max={MAX_HUMAN_WAIT_MINUTES} step={1} required defaultValue={waitMinutes} className={fieldClass} />
                  </Field>
                </div>
                <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm text-warning">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {t("‘মানুষ দরকার’ চিহ্নিত কথোপকথনে bot কখনো দায়িত্ব নেয় না।")}
                </p>
                <div className="flex justify-end border-t border-border pt-4">
                  <button type="submit" className={buttonClass("primary", "md")}>{t("পছন্দ সংরক্ষণ")}</button>
                </div>
              </form>
            </Panel>

            <details className="group rounded-2xl border border-border bg-surface-2/50 text-sm">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
                <Info aria-hidden className="size-4 shrink-0" />
                {t("bot-এর মোড কীভাবে কাজ করে?")}
                <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-2 px-4 pb-4 leading-relaxed text-muted">
                <p>{t("নতুন চ্যানেল bot বন্ধ অবস্থায় শুরু হয়। মানুষ (ফোন/পেজ ইনবক্স/CRM) উত্তর দিলে ওই কথোপকথনে bot নিজে থেকেই থেমে যায়।")}</p>
                <p>{t("‘শুধু অফিস বন্ধের সময়’ মানে অফিস সময়ের বাইরে ও ছুটির দিনে bot উত্তর দেয়, অফিস খোলা থাকলে শুধু মানুষ। আসল নম্বরে প্রথমে এটা চালান, কিছুদিন দেখে ‘সবসময় চালু’ করুন।")}</p>
              </div>
            </details>
          </div>

          <Card className="p-4 sm:p-5 lg:sticky lg:top-4">
            <h2 className="text-base font-bold">{t("এক নজরে অটোমেশন")}</h2>
            <p className="mt-0.5 text-sm text-muted">{t("প্রতিটা উত্তরের ধরন আলাদা করে সাজান।")}</p>
            <ul className="mt-3 divide-y divide-border">
              {overview.map((o) => (
                <li key={o.href} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold">{o.title}</p>
                    {o.status}
                  </div>
                  <Link href={o.href} scroll={false} className="inline-flex min-h-10 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-semibold text-brand transition-colors hover:bg-brand-soft">
                    {o.action}
                    <ChevronRight aria-hidden className="size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {/* ---- Fixed messages: welcome, after hours, voice ---- */}
      {tab === "replies" && (
        <div className="grid items-stretch gap-6 lg:grid-cols-2 2xl:grid-cols-3">
          <MessageCard
            id="welcome"
            kind="welcome"
            icon={<Hand className="size-5" />}
            title={t("স্বাগত মেসেজ")}
            hint={t("নতুন গ্রাহকের প্রথম মেসেজে, বা অনেকদিন পর ফিরে এলে (৭২ ঘণ্টা)।")}
            text={textOf(welcome)}
            enabled={welcome?.row.enabled ?? true}
            saved={!!welcome}
            t={t}
          />

          <MessageCard
            id="office"
            kind="office_hours"
            icon={<Moon className="size-5" />}
            title={t("অফিস সময়ের বাইরে")}
            hint={t("অফিস সময়: {open}–{close} ({tz})। এর বাইরে এই মেসেজ যায় (১২ ঘণ্টায় একবার)।", { open: hours.open, close: hours.close, tz: hours.tz })}
            text={textOf(office)}
            enabled={office?.row.enabled ?? true}
            saved={!!office}
            t={t}
          >
            <p className="flex items-center gap-2 rounded-xl bg-surface-2/70 px-3 py-2 text-sm text-muted">
              <CalendarDays aria-hidden className="size-4 shrink-0" />
              <span>
                {t("ছুটির দিনের আলাদা বার্তা")}{" "}
                <Link href="/settings/holidays" className="font-semibold text-brand hover:underline">{t("ছুটির দিন")}</Link> {t("পেজে।")}
              </span>
            </p>
          </MessageCard>

          <Block
            id="voice"
            icon={<Mic className="size-5" />}
            title={t("ভয়েস মেসেজ পেলে")}
            status={<OnOff on={voice.enabled} t={t} />}
            t={t}
            className="lg:col-span-2 2xl:col-span-1"
            info={<p>{t("AI ভয়েস শুনতে পারে না। গ্রাহক ভয়েস পাঠালে চ্যাটে “মানুষ দরকার” চিহ্ন বসে, আর মানুষের জন্য অপেক্ষার সময়ের মধ্যে কেউ উত্তর না দিলে গ্রাহক এই বার্তা পান; পরপর কয়েকটা ভয়েসে একবারই, যতক্ষণ না কেউ উত্তর দেন। স্বাগত ও অফিস-সময়ের নোটিসের বদলে এটাই যায়।")}</p>}
          >
            <form key={JSON.stringify(voice)} action={setVoiceReplyAction} className="flex flex-1 flex-col gap-4">
              <Field label={t("গ্রাহককে যে বার্তা যাবে")}>
                <textarea name="text" rows={4} maxLength={MAX_VOICE_REPLY_CHARS} required defaultValue={voice.text} className={fieldClass} />
              </Field>
              <SaveRow enabled={voice.enabled} t={t} />
            </form>
          </Block>
        </div>
      )}

      {/* ---- Keyword replies ---- */}
      {tab === "keywords" && (
        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold leading-snug">{t("Keyword উত্তর")}</h2>
                <Badge>{t("{n}টি নিয়ম", { n: num(keywords.length) })}</Badge>
              </div>
              <p className="mt-0.5 text-sm text-muted">{t("গ্রাহকের মেসেজে keyword মিললে নিজে থেকে এই উত্তর যায়।")}</p>
            </div>
            {showNewRule ? (
              <Link href="?tab=keywords" scroll={false} className={buttonClass("secondary", "md")}>
                <X aria-hidden className="size-4" />
                {t("বাতিল করুন")}
              </Link>
            ) : (
              <Link href="?tab=keywords&new=1" scroll={false} className={buttonClass("primary", "md")}>
                <Plus aria-hidden className="size-4" />
                {t("নতুন নিয়ম")}
              </Link>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-4">
            {kwErr && <Alert tone="danger">{t(kwErr)}</Alert>}

            {showNewRule && (
              <form action={addKeywordAction} className="rounded-2xl border border-dashed border-brand/40 bg-brand-soft/40 p-4 sm:p-5">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
                  <Plus aria-hidden className="size-4 text-brand" />
                  {t("নতুন নিয়ম")}
                </h3>
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label={t("Keyword")}>
                    <input name="keywords" required autoFocus placeholder={t("Keyword (কমা দিয়ে আলাদা): 1, মূল্য, price")} className={fieldClass} />
                  </Field>
                  <Field label={t("কখন মিলবে")}>
                    <select name="match" defaultValue="contains" className={fieldClass}>
                      <option value="contains">{t("মেসেজে keyword থাকলে")}</option>
                      <option value="exact">{t("পুরো মেসেজ keyword-এর সমান হলে")}</option>
                    </select>
                  </Field>
                  <div className="md:col-span-2">
                    <Field label={t("উত্তর")}>
                      <textarea name="reply" rows={3} maxLength={1000} required className={fieldClass} />
                    </Field>
                  </div>
                  <Field label={t("ছবি বা ভিডিও (ঐচ্ছিক)")}>
                    <input name="file" type="file" accept={FILE_ACCEPT} className={cn(fieldClass, "py-1.5")} />
                  </Field>
                  <div className="flex items-end justify-end">
                    <button type="submit" className={buttonClass("primary", "md")}>
                      <Plus aria-hidden className="size-4" />
                      {t("যোগ করুন")}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {keywords.length === 0 ? (
              !showNewRule && <EmptyState title={t("কোনো keyword নিয়ম নেই।")} hint={t("ওপরের ‘নতুন নিয়ম’ বোতাম দিয়ে প্রথমটা যোগ করুন।")} />
            ) : (
              <>
                <KeywordSearch listId="kw-rules" />
                {/* A table on wide screens (keywords | reply | status), stacked rows on phones. */}
                <div id="kw-rules" className="overflow-hidden rounded-xl border border-border">
                  <div aria-hidden className="hidden grid-cols-[14rem_minmax(0,1fr)_9rem] gap-4 border-b border-border bg-surface-2/70 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-muted md:grid">
                    <span>{t("Keyword")}</span>
                    <span>{t("উত্তর")}</span>
                    <span className="text-right">{t("অবস্থা")}</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {keywords.map(({ row, a }) =>
                      a?.kind === "keyword" ? (
                        <li key={row.id} data-search={`${a.config.keywords.join(" ")} ${a.config.reply}`.toLowerCase()} className={cn("p-4 transition-colors hover:bg-surface-2/40", !row.enabled && "bg-surface-2/50")}>
                          <div className="grid gap-3 md:grid-cols-[14rem_minmax(0,1fr)_9rem] md:gap-4">
                            {/* Keywords and how they match */}
                            <div className="flex min-w-0 flex-col gap-2">
                              <div className="flex flex-wrap gap-1.5">
                                {a.config.keywords.map((k) => (
                                  <span key={k} className="max-w-full truncate rounded-lg bg-brand-soft px-2.5 py-0.5 text-sm font-semibold text-brand">{k}</span>
                                ))}
                              </div>
                              <p className="text-xs text-muted">{a.config.match === "exact" ? t("পুরো মেসেজ মিললে") : t("মেসেজে থাকলে")}</p>
                            </div>

                            {/* The reply, as the customer gets it */}
                            <div className={cn("flex min-w-0 flex-col gap-2", !row.enabled && "opacity-60")}>
                              <p className="line-clamp-5 whitespace-pre-wrap rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm leading-relaxed">{a.config.reply}</p>
                              {a.config.media && <MediaLine media={a.config.media} t={t} />}
                            </div>

                            {/* State and actions */}
                            <div className="flex items-center justify-between gap-2 md:flex-col md:items-end md:justify-start">
                              <form action={toggleAutomationAction} className="flex items-center gap-2">
                                <input type="hidden" name="id" value={row.id} />
                                <input type="hidden" name="enabled" value={String(!row.enabled)} />
                                <Badge tone={row.enabled ? "success" : "neutral"}>{row.enabled ? t("চালু") : t("বন্ধ আছে")}</Badge>
                                <button
                                  type="submit"
                                  role="switch"
                                  aria-checked={row.enabled}
                                  aria-label={row.enabled ? t("বন্ধ করুন") : t("চালু করুন")}
                                  title={row.enabled ? t("বন্ধ করুন") : t("চালু করুন")}
                                  className="inline-flex min-h-11 items-center"
                                >
                                  <span className={cn("relative h-6 w-11 rounded-full transition-colors after:absolute after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-all", row.enabled ? "bg-brand after:left-[1.375rem]" : "bg-border-strong after:left-0.5")} />
                                </button>
                              </form>
                              <div className="flex gap-1.5">
                                <a href={`#edit-${row.id}`} className={cn(btn, "min-h-9")}>
                                  <Pencil aria-hidden className="size-4" />
                                  {t("সম্পাদনা")}
                                </a>
                                <form action={deleteAutomationAction}>
                                  <input type="hidden" name="id" value={row.id} />
                                  <button type="submit" aria-label={t("মুছুন")} title={t("মুছুন")} className={cn(btn, "min-h-9 px-2.5 text-danger")}>
                                    <Trash2 aria-hidden className="size-4" />
                                  </button>
                                </form>
                              </div>
                            </div>
                          </div>

                          {/* Opened by the Edit link (#edit-<id>), CSS only. */}
                          <form id={`edit-${row.id}`} key={JSON.stringify(a.config)} action={updateKeywordAction} className="mt-4 hidden scroll-mt-24 space-y-3 rounded-xl border border-border bg-surface p-4 target:block">
                            <input type="hidden" name="id" value={row.id} />
                            <div className="grid gap-3 md:grid-cols-2">
                              <Field label={t("Keyword")}>
                                <input name="keywords" required defaultValue={a.config.keywords.join(", ")} className={fieldClass} />
                              </Field>
                              <Field label={t("কখন মিলবে")}>
                                <select name="match" defaultValue={a.config.match} className={fieldClass}>
                                  <option value="contains">{t("মেসেজে keyword থাকলে")}</option>
                                  <option value="exact">{t("পুরো মেসেজ keyword-এর সমান হলে")}</option>
                                </select>
                              </Field>
                              <div className="md:col-span-2">
                                <Field label={t("উত্তর")}>
                                  <textarea name="reply" rows={4} maxLength={1000} required defaultValue={a.config.reply} className={fieldClass} />
                                </Field>
                              </div>
                              <Field label={a.config.media ? t("ছবি/ভিডিও বদলান") : t("ছবি বা ভিডিও (ঐচ্ছিক)")}>
                                <input name="file" type="file" accept={FILE_ACCEPT} className={cn(fieldClass, "py-1.5")} />
                              </Field>
                              {a.config.media && (
                                <label className="flex min-h-11 items-center gap-2 self-end text-sm">
                                  <input type="checkbox" name="removeMedia" className="size-4" /> {t("ছবি/ভিডিও সরিয়ে দিন")}
                                </label>
                              )}
                            </div>
                            <div className="flex justify-end gap-2 border-t border-border pt-3">
                              <a href="#kw-rules" className={buttonClass("secondary", "md")}>{t("বাতিল করুন")}</a>
                              <button type="submit" className={buttonClass("primary", "md")}>{t("সংরক্ষণ")}</button>
                            </div>
                          </form>
                        </li>
                      ) : null,
                    )}
                  </ul>
                </div>
              </>
            )}

            <details className="group rounded-xl bg-surface-2/70 text-sm">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 font-semibold text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
                <Info aria-hidden className="size-4 shrink-0" />
                {t("কীভাবে কাজ করে?")}
                <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-2 px-3 pb-3 leading-relaxed text-muted">
                <p>{t("গ্রাহকের মেসেজে keyword থাকলে এই উত্তর যায় (বাংলা ও ইংরেজি সংখ্যা সমান ধরা হয়: ১ = 1)। মেনুর জন্য একটা নিয়মে keyword menu, মেনু দিয়ে অপশনের তালিকা লিখুন।")}</p>
                <p>{t("উত্তরের সাথে একটা ছবি (JPEG/PNG, ৫ MB পর্যন্ত) বা ভিডিও (MP4, ১৬ MB পর্যন্ত) দিতে পারেন; উত্তরের লেখা তার নিচে যায়। লেখায় লিংক দিলে WhatsApp-এ লিংকের প্রিভিউ দেখায়।")}</p>
              </div>
            </details>
          </div>
        </Card>
      )}

      {tab === "consent" && (
      <Block
        id="consent"
        icon={<MessageSquareHeart className="size-5" />}
        title={t("Broadcast-এর সম্মতি চাওয়া")}
        status={<OnOff on={consentOn} t={t} />}
        t={t}
        info={<p>{t("WhatsApp-এ কথোপকথন থেমে গেলে (গ্রাহকের শেষ মেসেজের নির্দিষ্ট মিনিট পরে) একবার দুটো বোতামসহ এই প্রশ্ন যায়; গ্রাহক মানুষের অপেক্ষায় থাকলে বা কেউ কথা বলতে থাকলে যায় না। “হ্যাঁ” চাপলে broadcast তালিকায় আসেন, “না” চাপলে আসেন না, আর দুটোতেই নিচের উত্তর যায়; আর কখনো জিজ্ঞেস করা হয় না। bot বন্ধ থাকলেও এটা চলে, খরচ নেই।")}</p>}
      >
        {/* key: React resets the form after the action, so remount when the saved values change */}
        <form key={JSON.stringify([consent, consentOn])} action={saveConsentAction} className="flex flex-col gap-5">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid content-start gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label={t("শিরোনাম (ঐচ্ছিক, সর্বোচ্চ ৬০ অক্ষর)")}>
                  <input name="header" maxLength={60} defaultValue={consent.header} className={fieldClass} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label={t("প্রশ্ন")}>
                  <textarea name="text" rows={3} maxLength={1000} required defaultValue={consent.text} className={fieldClass} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label={t("নিচের ছোট লেখা (ঐচ্ছিক, সর্বোচ্চ ৬০ অক্ষর)")}>
                  <input name="footer" maxLength={60} defaultValue={consent.footer} className={fieldClass} />
                </Field>
              </div>
              <Field label={t("“হ্যাঁ” বোতাম (সর্বোচ্চ ২০ অক্ষর)")}>
                <input name="yes" maxLength={20} required defaultValue={consent.yes} className={fieldClass} />
              </Field>
              <Field label={t("“না” বোতাম (সর্বোচ্চ ২০ অক্ষর)")}>
                <input name="no" maxLength={20} required defaultValue={consent.no} className={fieldClass} />
              </Field>
              <Field label={t("“হ্যাঁ” চাপলে উত্তর")}>
                <textarea name="yesReply" rows={2} maxLength={1000} required defaultValue={consent.yesReply} className={fieldClass} />
              </Field>
              <Field label={t("“না” চাপলে উত্তর")}>
                <textarea name="noReply" rows={2} maxLength={1000} required defaultValue={consent.noReply} className={fieldClass} />
              </Field>
              <Field label={t("কথোপকথন থামার কত মিনিট পরে জিজ্ঞেস করবে")}>
                <input name="delayMinutes" type="number" min={0} max={MAX_CONSENT_DELAY_MINUTES} required defaultValue={consent.delayMinutes} className={cn(fieldClass, "w-32")} />
              </Field>
            </div>

            {/* The saved question as the customer sees it on WhatsApp. */}
            <div className="min-w-0">
              <p className="mb-2 text-sm font-semibold">{t("গ্রাহক যেমন দেখবেন")}</p>
              <div className="chat-wallpaper rounded-2xl border border-border p-4">
                <div className="max-w-[17rem] rounded-xl rounded-tl-sm bg-surface p-3 text-sm shadow-card">
                  {consent.header && <p className="font-bold">{consent.header}</p>}
                  <p className="whitespace-pre-wrap">{consent.text}</p>
                  {consent.footer && <p className="mt-1 text-xs text-muted">{consent.footer}</p>}
                </div>
                <div className="mt-1 grid max-w-[17rem] grid-cols-2 gap-1">
                  {[consent.yes, consent.no].map((label, i) => (
                    <span key={i} className="truncate rounded-lg bg-surface px-2 py-2 text-center text-sm font-semibold text-tick-read shadow-card">{label}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <SaveRow enabled={consentOn} t={t} />
        </form>
      </Block>
      )}
    </PageShell>
  );
}
