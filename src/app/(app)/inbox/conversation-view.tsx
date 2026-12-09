import Link from "next/link";
import { AlertCircle, Ban, Check, CheckCheck, CircleCheck, Clock, FileText, Loader2, RotateCcw, StickyNote } from "lucide-react";
import { Alert, Avatar, Badge, buttonClass, cn } from "@/components/ui";
import { AdmissionChip } from "./admission-chip";
import { StageSelector } from "./stage-selector";
import { TransferDialog } from "./transfer-dialog";
import type { LifecycleStage } from "@/core/contacts/stages";
import { statusAction } from "@/core/inbox/actions";
import { recentStickers, type ConversationDetail } from "@/core/inbox/queries";
import { db } from "@/db";
import { getBotName } from "@/core/automation/bot-name";
import { replyWindow } from "@/core/inbox/window";
import { retryMediaAction } from "@/core/media/actions";
import { kindOf } from "@/core/media/types";
import { unsupportedInfo, unsupportedLabel } from "@/core/inbox/unsupported";
import { formatClock, formatDayLabel, formatFull, sameDay } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n";
import type { QuickReply } from "@/core/inbox/quick-reply-match";
import { ChatScroller, ReplyForm } from "./client-bits";
import { Reactable } from "./message-react";
import { NewOrderButton } from "./new-order-button";
import { AssignSelect, HeaderBar } from "./header-controls";
import type { OrderStatus } from "@/core/orders/rules";
import { TagsButton, type TagView } from "./tag-bar";
import { HeaderMenu } from "./header-menu";
import { TemplatePanel, type TemplateOption } from "./template-panel";
import { RequestNumber } from "./request-number";
import { isBsuid } from "@/channels/whatsapp/recipient";
import type { InboxParams } from "./page";

type Message = ConversationDetail["messages"][number];
type Note = ConversationDetail["notes"][number];
/** What a quote block needs of the quoted message. */
type Quoted = Pick<Message, "externalId" | "direction" | "type" | "body" | "deletedAt">;

export const TYPE_LABEL: Record<string, string> = {
  image: "ছবি",
  video: "ভিডিও",
  audio: "অডিও",
  document: "ডকুমেন্ট",
  file: "ফাইল",
  sticker: "স্টিকার",
  location: "লোকেশন",
  contacts: "কন্টাক্ট",
  postback: "বোতাম",
  template: "টেমপ্লেট",
  media_placeholder: "মিডিয়া",
  unsupported: "অসমর্থিত মেসেজ",
};

/** The quoted message's text, or the kind of file it is. */
function quotePreview(q: Quoted, t: TFn): string {
  if (q.deletedAt) return t("মেসেজটি মুছে ফেলা হয়েছে");
  return (q.body ?? t(TYPE_LABEL[q.type] ?? q.type)).slice(0, 300);
}

function senderLabel(m: Message, t: TFn, botName: string): string | null {
  if (m.direction === "inbound") return null;
  if (m.sentByBot) return botName;
  if (m.sentByUserName) return m.sentByUserName;
  if (m.source === "phone_app") return t("ফোন অ্যাপ থেকে");
  if (m.source === "page_inbox") return t("পেজ ইনবক্স থেকে");
  return null;
}

const STATUS: Record<Message["status"], { label: string; icon: typeof Check }> = {
  pending: { label: "পাঠানো হচ্ছে", icon: Clock },
  sent: { label: "পাঠানো হয়েছে", icon: Check },
  delivered: { label: "পৌঁছেছে", icon: CheckCheck },
  read: { label: "দেখা হয়েছে", icon: CheckCheck },
  failed: { label: "ব্যর্থ", icon: AlertCircle },
};

/** One reaction per side (customer / us), the latest one wins; an empty emoji means it was taken back. */
type Reactions = { inbound?: string; outbound?: string };

/**
 * Turns the raw thread into what is drawn: reaction rows are folded into the message they react to,
 * internal notes are slotted in by time, and the reply each message quotes is looked up.
 */
function buildTimeline(messages: Message[], notes: Note[], quotedOlder: Quoted[]) {
  const reactions = new Map<string, Reactions>();
  const byExternalId = new Map<string, Quoted>();
  for (const q of quotedOlder) if (q.externalId) byExternalId.set(q.externalId, q);
  const shown: Message[] = [];
  for (const m of messages) {
    if (m.type === "reaction") {
      if (!m.reactionTo) continue;
      const r = reactions.get(m.reactionTo) ?? {};
      r[m.direction] = m.body ?? "";
      reactions.set(m.reactionTo, r);
      continue;
    }
    if (m.externalId) byExternalId.set(m.externalId, m);
    // Edits/deletions stored as messages of their own before they were applied in place (old rows).
    if (m.type === "edit" || m.type === "revoke") continue;
    shown.push(m);
  }
  type Item = { kind: "message"; at: Date; m: Message } | { kind: "note"; at: Date; n: Note };
  const items: Item[] = [...shown.map((m) => ({ kind: "message" as const, at: m.sentAt, m })), ...notes.map((n) => ({ kind: "note" as const, at: n.createdAt, n }))];
  items.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { items, reactions, byExternalId };
}

const GROUP_GAP_MS = 10 * 60_000;

/** The attached file: the picture / player / download link, a "loading" note, or a retry button. */
function Attachment({ m, t, num }: { m: Message; t: TFn; num: (n: number) => string }) {
  if (!m.mediaId) return null;
  const src = `/api/media/${m.mediaId}`;
  if (m.mediaStatus === "ready") {
    const group = kindOf(m.mediaMime)?.group;
    // A sticker is shown as itself, small and uncropped (as in WhatsApp), not as a photo.
    if (m.type === "sticker" && group === "image")
      // eslint-disable-next-line @next/next/no-img-element -- private, auth-protected file
      return <img src={src} alt={t("স্টিকার")} loading="lazy" className="mb-1 size-36 object-contain" />;
    if (group === "image")
      return (
        <a href={src} target="_blank" rel="noreferrer" className="-mx-1 -mt-0.5 mb-1 block overflow-hidden rounded-md">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-protected file, not optimizable by next/image */}
          <img src={src} alt={m.body || t("ছবি")} loading="lazy" className="max-h-80 w-full object-cover" />
        </a>
      );
    if (group === "audio") return <audio controls preload="metadata" src={src} className="mb-1 h-11 w-64 max-w-full" />;
    if (group === "video") return <video controls preload="metadata" src={src} className="-mx-1 -mt-0.5 mb-1 max-h-80 max-w-full rounded-md" />;
    const kb = m.mediaSize ? Math.max(1, Math.round(m.mediaSize / 1024)) : null;
    return (
      <a href={src} download className="mb-1 flex items-center gap-2.5 rounded-md bg-black/5 px-3 py-2.5 text-sm font-medium hover:bg-black/10 dark:bg-white/5">
        <FileText aria-hidden className="size-6 shrink-0 opacity-70" />
        <span className="min-w-0 flex-1 truncate">{m.mediaName ?? t("ফাইল")}</span>
        {kb && <span className="shrink-0 text-xs opacity-70">{num(kb)} KB</span>}
      </a>
    );
  }
  if (m.mediaStatus === "failed")
    return (
      <form action={retryMediaAction} className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <input type="hidden" name="id" value={m.mediaId} />
        <span>{t(m.mediaError ?? "ফাইল নামানো যায়নি")}</span>
        <button type="submit" className="rounded-md border border-current px-2 py-0.5 font-semibold">{t("আবার চেষ্টা")}</button>
      </form>
    );
  return (
    <p className="mb-1 inline-flex items-center gap-1.5 text-xs opacity-80">
      <Loader2 aria-hidden className="size-3.5 animate-spin" />
      {t("ফাইল আসছে…")}
    </p>
  );
}

/** The bubble's little corner tail (first message of a group only), drawn in the bubble's colour. */
function Tail({ out }: { out: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 8 13" className={cn("absolute top-0 h-[13px] w-2", out ? "-right-2 text-bubble-out" : "-left-2 -scale-x-100 text-surface")}>
      <path d="M0 0h8L1.5 10.5C1 11.3 0 11 0 10z" className="fill-current" />
    </svg>
  );
}

function Bubble({
  m,
  t,
  intl,
  num,
  first,
  reactions,
  quoted,
  actIn,
  canReact,
  canReply,
  botName,
}: {
  m: Message;
  t: TFn;
  /** Shown above the bot's messages. */
  botName: string;
  intl: string;
  num: (n: number) => string;
  first: boolean;
  reactions?: Reactions;
  quoted?: Quoted | null;
  /** The conversation id, when staff may act on its messages (react / reply). */
  actIn?: string;
  /** Emoji reactions (WhatsApp, reply window open). */
  canReact?: boolean;
  /** Quoting a message in a reply (any channel, reply window open). */
  canReply?: boolean;
}) {
  const out = m.direction === "outbound";
  const deleted = !!m.deletedAt;
  // Only a message the provider accepted has an id to react to or quote.
  const actable = !!actIn && !!m.externalId && m.status !== "pending" && m.status !== "failed";
  const canAct = actable && !deleted && (!!canReact || !!canReply);
  const width = "max-w-[85%] sm:max-w-[70%] lg:max-w-[62%]";
  const label = first ? senderLabel(m, t, botName) : null;
  // The type chip only when there is no file to show (history, unsupported, or a type we do not fetch).
  const unsupported = m.type === "unsupported" ? unsupportedLabel(unsupportedInfo({ errors: [{ code: m.unsupportedCode ?? undefined }], unsupported: { type: m.unsupportedKind } })) : null;
  const media = deleted
    ? null
    : unsupported
      ? t(unsupported.text) + (unsupported.kind ? ` (${unsupported.kind})` : "")
      : m.type !== "text" && !m.mediaId
        ? t(TYPE_LABEL[m.type] ?? m.type)
        : null;
  const status = { ...STATUS[m.status], label: t(STATUS[m.status].label) };
  const StatusIcon = status.icon;
  const emojis = [reactions?.inbound, reactions?.outbound].filter((e): e is string => !!e);
  const reactionTitle = [reactions?.inbound && t("গ্রাহক") + ": " + reactions.inbound, reactions?.outbound && t("আমরা") + ": " + reactions.outbound].filter(Boolean).join(" · ");

  const meta = (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-none", out ? "text-bubble-out-muted" : "text-muted")}>
      {m.editedAt && !deleted && (
        <span title={t("সম্পাদিত") + ": " + formatFull(m.editedAt, intl)} className="italic">
          {t("সম্পাদিত")}
        </span>
      )}
      <time dateTime={m.sentAt.toISOString()} title={formatFull(m.sentAt, intl)}>{formatClock(m.sentAt, intl)}</time>
      {out && (
        <span title={status.label} className="inline-flex">
          <StatusIcon aria-hidden className={cn("size-3.5", m.status === "read" && "text-tick-read", m.status === "failed" && "text-danger")} />
          <span className="sr-only">{status.label}</span>
        </span>
      )}
    </span>
  );

  return (
    <div id={m.externalId ? `m-${m.externalId}` : undefined} className={cn("flex scroll-mt-16", out ? "justify-end" : "justify-start", first ? "mt-2.5" : "mt-0.5", emojis.length > 0 && "mb-3.5")}>
      {(() => {
        const bubble = (
          <div
            className={cn(
              "relative rounded-lg px-2.5 pb-1.5 pt-1.5 text-[15px] leading-normal shadow-[0_1px_0.5px_rgb(0_0_0/0.13)]",
              canAct ? "max-w-full" : width,
              out ? "bg-bubble-out text-bubble-out-fg" : "bg-surface text-fg",
              first && (out ? "rounded-tr-none" : "rounded-tl-none"),
              m.status === "failed" && "ring-1 ring-danger",
            )}
          >
            {first && <Tail out={out} />}
            {label && <div className={cn("mb-0.5 text-xs font-semibold", out ? "text-bubble-out-muted" : "text-muted")}>{label}</div>}

            {quoted !== undefined && (
              <a
                href={quoted?.externalId ? `#m-${quoted.externalId}` : undefined}
                className={cn("mb-1 block rounded-md border-l-4 px-2 py-1 text-[13px]", out ? "border-bubble-out-muted/60 bg-black/5" : "border-brand/70 bg-surface-2")}
              >
                <span className="block text-xs font-semibold text-brand">{quoted ? (quoted.direction === "inbound" ? t("গ্রাহক") : t("আমরা")) : t("পুরনো মেসেজ")}</span>
                <span className="line-clamp-2 break-words opacity-80">
                  {quoted ? quotePreview(quoted, t) : t("যে মেসেজের উত্তর, সেটা এখানে লোড হয়নি।")}
                </span>
              </a>
            )}

            {media && <div className={cn("mb-1 inline-flex rounded bg-black/10 px-1.5 py-0.5 text-xs", unsupported && "max-w-72")}>{media}</div>}
            {!deleted && <Attachment m={m} t={t} num={num} />}

            {deleted ? (
              // The sender deleted it (as in WhatsApp, its content is no longer shown).
              <p className={cn("inline-flex items-center gap-1.5 pr-14 italic", out ? "text-bubble-out-muted" : "text-muted")}>
                <Ban aria-hidden className="size-4 shrink-0" />
                {out ? t("মেসেজটি মুছে ফেলা হয়েছে") : t("গ্রাহক মেসেজটি মুছে দিয়েছেন")}
              </p>
            ) : m.body ? (
              // The time sits in the last line's corner, WhatsApp style: an invisible spacer reserves its room.
              <p className="whitespace-pre-wrap break-words">
                {m.body}
                <span aria-hidden className={cn("inline-block", out ? (m.editedAt ? "w-[7.75rem]" : "w-[4.25rem]") : m.editedAt ? "w-[6.5rem]" : "w-12")} />
              </p>
            ) : null}
            <div className={cn(m.body || deleted ? "absolute bottom-1.5 right-2.5" : "flex justify-end")}>{meta}</div>
            {m.status === "failed" && m.error && <div className="mt-1 text-xs font-medium text-danger">⚠ {t(m.error)}</div>}

            {emojis.length > 0 && (
              <span
                role="img"
                aria-label={t("রিঅ্যাকশন") + ": " + reactionTitle}
                title={reactionTitle}
                className={cn(
                  "absolute -bottom-4 inline-flex h-6 items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 text-sm leading-none shadow-card",
                  out ? "right-2" : "left-2",
                )}
              >
                {emojis.map((e, i) => (
                  <span key={i}>{e}</span>
                ))}
              </span>
            )}
          </div>
        );
        return canAct ? (
          <Reactable
            conversationId={actIn!}
            messageId={m.id}
            mine={reactions?.outbound ?? ""}
            out={out}
            canReact={!!canReact}
            reply={canReply ? { who: out ? t("আমরা") : t("গ্রাহক"), preview: quotePreview(m, t) } : undefined}
            className={width}
          >
            {bubble}
          </Reactable>
        ) : (
          bubble
        );
      })()}
    </div>
  );
}

function NoteCard({ n, t, intl }: { n: Note; t: TFn; intl: string }) {
  return (
    <div className="my-2.5 flex justify-center">
      <div className="w-full max-w-md rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-sm shadow-card">
        <p className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold text-warning">
          <StickyNote aria-hidden className="size-3.5" />
          {t("অভ্যন্তরীণ নোট")} · {n.userName ?? "—"} · <time title={formatFull(n.createdAt, intl)}>{formatClock(n.createdAt, intl)}</time>
        </p>
        <p className="whitespace-pre-wrap break-words text-fg">{n.body}</p>
      </div>
    </div>
  );
}

const WINDOW_TEXT = {
  no_customer_message: "এই গ্রাহক এখনো কোনো মেসেজ পাঠাননি, তাই উত্তর দেওয়া যাবে না।",
  template_required: "২৪ ঘণ্টা পার হয়ে গেছে। WhatsApp-এ এখন শুধু অনুমোদিত template পাঠানো যায়; নিচ থেকে একটা বেছে নিন।",
  expired: "উত্তর দেওয়ার সময় (Messenger-এ সর্বোচ্চ ৭ দিন) শেষ।",
} as const;

/** Shown in place of the reply box while replies are closed (short: the reason, and what you can do). */
const LOCK_TEXT = {
  ...WINDOW_TEXT,
  template_required: "২৪ ঘণ্টা পার হয়ে গেছে, তাই সাধারণ মেসেজ যাবে না। ওপর থেকে অনুমোদিত template পাঠান।",
} as const;

export async function ConversationView({
  detail,
  users,
  viewer,
  quickReplies,
  allTags,
  templatePanel,
  stages = [],
  aiAvailable = true,
  aiDisabledReason,
  orders = [],
}: {
  templatePanel?: { templates: TemplateOption[]; optedIn: boolean };
  quickReplies: QuickReply[];
  allTags: TagView[];
  detail: ConversationDetail;
  users: { id: string; name: string; role: "admin" | "agent" }[];
  viewer: { id: string; role: "admin" | "agent" };
  params: InboxParams;
  stages?: LifecycleStage[];
  aiAvailable?: boolean;
  aiDisabledReason?: "no_provider" | "no_knowledge";
  orders?: { id: string; label: string; status: OrderStatus; title: string }[];
}) {
  const { t, num, intl } = await getT();
  const botName = await getBotName(db);
  const { conversation: c, messages, quotedOlder, notes, contactTags } = detail;
  const name = c.contactName ?? c.identityDisplayName ?? c.identityExternalId;
  const win = replyWindow(c.channelType, c.lastCustomerMessageAt, { sender: "human" });
  const closed = c.status === "closed";
  const hiddenNumber = c.channelType === "whatsapp" && isBsuid(c.identityExternalId);
  // Stickers can only be sent on WhatsApp (and only inside the reply window).
  const stickers = c.channelType === "whatsapp" && win.mode === "open" ? await recentStickers(db) : undefined;
  // Reacting to a message is a WhatsApp message too: same channel and window rules.
  const canReact = c.channelType === "whatsapp" && win.mode === "open";
  // Quoting a message in a reply: whenever a reply can be sent at all.
  const canReply = win.mode !== "closed";
  const { items, reactions, byExternalId } = buildTimeline(messages, notes, quotedOlder);
  const lastMessage = messages.at(-1);

  // Agents may only pick themselves; admins may pick anyone.
  const assignable = viewer.role === "admin" ? users : users.filter((u) => u.id === viewer.id);

  return (
    <>
      <HeaderBar
        identity={
          <>
            <Link href={`/contacts/${c.contactId}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-0.5 pr-1" title={t("কন্টাক্ট দেখুন")}>
              <Avatar name={name} channel={c.channelType} size="md" src={c.hasAvatar ? `/api/avatar/${c.identityId}` : null} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="flex items-center gap-2">
                  <span className="truncate text-base font-bold tracking-tight">{name}</span>
                  {closed && <Badge className="shrink-0">{t("বন্ধ")}</Badge>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted">
                  {hiddenNumber ? t("নম্বর লুকানো (username)") : c.identityExternalId} · {c.channelName}
                </span>
              </span>
            </Link>
          </>
        }
        actions={
          <>
            <form action={statusAction}>
              <input type="hidden" name="conversationId" value={c.id} />
              <input type="hidden" name="status" value={closed ? "open" : "closed"} />
              <button
                type="submit"
                aria-label={closed ? t("আবার খুলুন") : t("সমাধান হয়েছে")}
                title={closed ? t("আবার খুলুন") : t("সমাধান হয়েছে")}
                className={buttonClass(closed ? "secondary" : "primary", "sm", "!h-10 !min-w-10 !px-0 sm:!px-3")}
              >
                {closed ? <RotateCcw aria-hidden className="size-[18px]" /> : <CircleCheck aria-hidden className="size-[18px]" />}
                <span className="hidden sm:inline">{closed ? t("আবার খুলুন") : t("সমাধান হয়েছে")}</span>
              </button>
            </form>
            <HeaderMenu conversationId={c.id} contactId={c.contactId} contactName={name} botPaused={c.botPaused && !c.needsHuman} orders={orders} />
          </>
        }
        details={
          <>
            {c.admissionKind && c.admissionSnapshot && <AdmissionChip kind={c.admissionKind} snap={c.admissionSnapshot} checkedAt={c.admissionCheckedAt} />}
            {stages.length > 0 && <StageSelector contactId={c.contactId} currentStageId={c.stageId} stages={stages} />}
            <AssignSelect conversationId={c.id} current={c.assignedUserId} currentName={c.assigneeName} options={assignable.map((u) => ({ id: u.id, name: u.name }))} />
            <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-border md:block" />
            <NewOrderButton contactId={c.contactId} contactLabel={name} conversationId={c.id} openCount={orders.filter((o) => o.status === "pending" || o.status === "in_progress").length} />
            <TransferDialog
              conversationId={c.id}
              currentAssigneeId={c.assignedUserId}
              currentAssigneeName={c.assigneeName}
              users={users}
              viewerId={viewer.id}
              viewerRole={viewer.role}
            />
            <TagsButton contactId={c.contactId} tags={contactTags} allTags={allTags} />
          </>
        }
        alert={
          c.needsHuman ? (
            <Alert tone="danger">
              <strong>{t("bot উত্তর দিতে পারেনি, একজন মানুষ দরকার।")}</strong> {t("আপনি উত্তর দিলে বা কথোপকথন সমাধান করলে এই চিহ্ন সরে যাবে।")}
            </Alert>
          ) : null
        }
      />

      <ChatScroller trigger={`${c.id}:${messages.length}:${notes.length}:${lastMessage?.status ?? ""}`} conversationId={c.id}>
        {items.length === 0 && <p className="py-8 text-center text-sm text-muted">{t("কোনো মেসেজ নেই।")}</p>}
        {items.map((item, i) => {
          const prev = items[i - 1];
          const showDay = !prev || !sameDay(prev.at, item.at);
          const day = showDay && (
            <div className="sticky top-2 z-10 my-3 flex justify-center">
              <span className="rounded-lg bg-surface/95 px-3 py-1 text-xs font-medium text-muted shadow-card backdrop-blur">{formatDayLabel(item.at, new Date(), intl, t("আজ"))}</span>
            </div>
          );
          if (item.kind === "note") {
            return (
              <div key={`n-${item.n.id}`}>
                {day}
                <NoteCard n={item.n} t={t} intl={intl} />
              </div>
            );
          }
          const m = item.m;
          // A new group starts on a new day, after a note, a different sender, or a pause of 10+ minutes.
          const first =
            showDay ||
            prev.kind !== "message" ||
            prev.m.direction !== m.direction ||
            senderLabel(prev.m, t, botName) !== senderLabel(m, t, botName) ||
            m.sentAt.getTime() - prev.m.sentAt.getTime() > GROUP_GAP_MS;
          return (
            <div key={m.id}>
              {day}
              <Bubble
                m={m}
                t={t}
                botName={botName}
                intl={intl}
                num={num}
                first={first}
                reactions={m.externalId ? reactions.get(m.externalId) : undefined}
                quoted={m.quotedId ? (byExternalId.get(m.quotedId) ?? null) : undefined}
                actIn={c.id}
                canReact={canReact}
                canReply={canReply && m.type !== "reaction"}
              />
            </div>
          );
        })}
      </ChatScroller>

      {/*
        Bottom panel. On a phone the reply box must always be on screen, so the notices (reply window,
        templates, hidden number) sit above it in a capped, scrollable area and the composer is last,
        padded clear of the home indicator.
      */}
      <div className="shrink-0 border-t border-border bg-surface">
        {(hiddenNumber || win.mode === "human_agent_only" || (win.mode === "closed" && win.reason === "template_required" && templatePanel)) && (
          <div className="scroll-thin max-h-[40dvh] space-y-3 overflow-y-auto px-3 pt-3 sm:px-4 md:max-h-[50dvh]">
            {hiddenNumber && <RequestNumber conversationId={c.id} canSend={win.mode === "open"} />}
            {win.mode === "closed" && win.reason === "template_required" && templatePanel && (
              <TemplatePanel conversationId={c.id} templates={templatePanel.templates} optedIn={templatePanel.optedIn} />
            )}
            {win.mode === "human_agent_only" && (
              <Alert tone="info">{t("২৪ ঘণ্টা পার হয়েছে। আপনি এখনো উত্তর দিতে পারবেন (Human Agent), শেষ সময় {time}।", { time: formatFull(win.closesAt, intl) })}</Alert>
            )}
          </div>
        )}

        <div className="px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
          <ReplyForm
            conversationId={c.id}
            disabled={win.mode === "closed"}
            quickReplies={quickReplies}
            aiAvailable={aiAvailable}
            aiDisabledReason={aiDisabledReason}
            noteCount={notes.length}
            lockedText={win.mode === "closed" ? t(LOCK_TEXT[win.reason]) : undefined}
            stickers={stickers}
          />
        </div>
      </div>
    </>
  );
}
