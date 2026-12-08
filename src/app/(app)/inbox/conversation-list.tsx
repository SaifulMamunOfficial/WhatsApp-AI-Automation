import Link from "next/link";
import { Clock, FileText, Image as ImageIcon, MessageSquare, Mic, Search, UserRound, Video } from "lucide-react";
import { Avatar, ChannelBadge, EmptyState, cn } from "@/components/ui";
import { STAGE_COLOR_MAP } from "@/components/stage-pill";
import { formatSlaBadgeLabel, formatSlaShort } from "@/core/inbox/sla";
import type { ConversationRow } from "@/core/inbox/queries";
import type { LifecycleStage } from "@/core/contacts/stages";
import { formatListTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { FiltersSheet } from "./filters-sheet";
import { InboxFilters } from "./inbox-filters";
import { inboxHref } from "./inbox-href";
import { TYPE_LABEL } from "./conversation-view";

const PREVIEW_ICON: Record<string, typeof Mic> = { audio: Mic, image: ImageIcon, video: Video, document: FileText };

/** Media previews are stored as "[audio]", "[image]"...: show a small icon and a word instead. */
function mediaPreview(preview: string | null): { type: string; caption: string } | null {
  const m = preview?.match(/^\[([a-z_]+)\]\s*([\s\S]*)$/);
  return m && TYPE_LABEL[m[1]] ? { type: m[1], caption: m[2] } : null;
}
import type { InboxParams } from "./page";

export { ChannelBadge };

export { inboxHref };

export async function ConversationList({
  conversations,
  params,
  selectedId,
  stages = [],
  unrepliedCount = 0,
}: {
  conversations: ConversationRow[];
  params: InboxParams;
  selectedId?: string;
  stages?: LifecycleStage[];
  unrepliedCount?: number;
}) {
  const { t, num, intl, locale } = await getT();

  return (
    <>
      <div className="space-y-3 border-b border-border p-3">
        <div className="hidden items-center justify-between md:flex">
          <h1 className="text-xl font-bold tracking-tight">{t("ইনবক্স")}</h1>
          <span className="text-sm text-muted">{t("{n}টি", { n: num(conversations.length) })}</span>
        </div>

        <div className="flex items-center gap-2">
        <form action="/inbox" role="search" className="relative min-w-0 flex-1">
          {params.channel && <input type="hidden" name="channel" value={params.channel} />}
          {params.assigned !== "all" && <input type="hidden" name="assigned" value={params.assigned} />}
          {params.status !== "open" && <input type="hidden" name="status" value={params.status} />}
          {params.needs && <input type="hidden" name="needs" value={params.needs} />}
          {params.unreplied && <input type="hidden" name="unreplied" value={params.unreplied} />}
          {params.stage && <input type="hidden" name="stage" value={params.stage} />}
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          <input
            type="search"
            name="q"
            defaultValue={params.q ?? ""}
            maxLength={100}
            aria-label={t("কথোপকথন খুঁজুন")}
            placeholder={t("নাম, নম্বর বা মেসেজ")}
            className="block min-h-11 w-full rounded-xl border border-border-strong bg-surface pl-10 pr-3 text-[15px] transition-colors placeholder:text-muted/70 hover:border-muted focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15"
          />
        </form>
        <div className="md:hidden">
          <FiltersSheet params={params} stages={stages} unrepliedCount={unrepliedCount} />
        </div>
        </div>

        <div className="hidden md:block">
          <InboxFilters params={params} stages={stages} unrepliedCount={unrepliedCount} />
        </div>
      </div>

      <ul className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {conversations.length === 0 && (
          <li>
            <EmptyState icon={<MessageSquare aria-hidden className="size-8" />} title={t("কোনো কথোপকথন নেই")} hint={t("ফিল্টার বদলে দেখুন, বা নতুন মেসেজ এলে এখানে দেখা যাবে।")} />
          </li>
        )}
        {conversations.map((c) => {
          const name = c.contactName ?? c.identityDisplayName ?? c.identityExternalId;
          const selected = c.id === selectedId;
          const unread = c.unreadCount > 0;
          const stageColor = c.stageName ? (STAGE_COLOR_MAP[c.stageColorKey ?? "slate"] ?? STAGE_COLOR_MAP.slate) : null;
          const slaLong = c.sla ? formatSlaBadgeLabel(c.sla.waitMinutes, locale) : null;
          return (
            <li key={c.id}>
              {/*
                Two lines carry what matters (who, what, when, and one cluster of signals); a third,
                quiet line holds the stage and the assignee. Channel = the avatar's corner badge.
              */}
              <Link
                href={inboxHref(params, { c: c.id })}
                aria-current={selected ? "true" : undefined}
                className={cn(
                  "relative flex items-start gap-3 rounded-xl px-3 py-3 transition-colors duration-200",
                  "before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-full before:bg-brand before:transition-opacity before:content-['']",
                  selected ? "bg-brand-soft/70 before:opacity-100" : "before:opacity-0 hover:bg-surface-2/80",
                )}
              >
                <Avatar name={name} channel={c.channelType} size="md" />
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[15px] tracking-tight text-fg", unread ? "font-bold" : "font-semibold")}>{name}</span>
                    <time className={cn("shrink-0 text-xs tabular-nums", unread ? "font-semibold text-brand" : "text-muted")}>
                      {formatListTime(c.lastMessageAt, new Date(), intl)}
                    </time>
                  </div>

                  <div className="mt-0.5 flex items-center gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-sm", unread ? "font-medium text-fg" : "text-muted")}>{(() => {
                        const media = mediaPreview(c.lastMessagePreview);
                        if (!media) return c.lastMessagePreview ?? "—";
                        const Icon = PREVIEW_ICON[media.type];
                        return (
                          <>
                            {Icon && <Icon aria-hidden className="mr-1 inline size-3.5 -translate-y-px" />}
                            {media.caption || t(TYPE_LABEL[media.type])}
                          </>
                        );
                      })()}</span>
                    {c.needsHuman && (
                      <span
                        role="img"
                        aria-label={t("মানুষ দরকার")}
                        title={t("মানুষ দরকার")}
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-danger text-white dark:text-[#111b21]"
                      >
                        <UserRound aria-hidden className="size-3" strokeWidth={2.6} />
                      </span>
                    )}
                    {c.sla && slaLong && (
                      <span
                        title={slaLong}
                        aria-label={slaLong}
                        className={cn(
                          "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-bold tabular-nums",
                          c.sla.color === "red" ? "bg-danger-soft text-danger" : c.sla.color === "yellow" ? "bg-warning-soft text-warning" : "text-success",
                        )}
                      >
                        <Clock aria-hidden className="size-3" strokeWidth={2.4} />
                        {formatSlaShort(c.sla.waitMinutes, locale)}
                      </span>
                    )}
                    {unread && (
                      <span
                        className="min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 text-brand-fg [background-image:var(--brand-grad)]"
                        aria-label={t("{n}টি অপঠিত", { n: num(c.unreadCount) })}
                      >
                        {c.unreadCount > 99 ? "99+" : num(c.unreadCount)}
                      </span>
                    )}
                  </div>

                  {(stageColor || c.assigneeName) && (
                    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                      {stageColor && (
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", stageColor.dot)} />
                          <span className="truncate">{c.stageName}</span>
                        </span>
                      )}
                      {stageColor && c.assigneeName && <span aria-hidden>·</span>}
                      {c.assigneeName && (
                        <span className="inline-flex min-w-0 items-center gap-1" title={t("দায়িত্বে") + ": " + c.assigneeName}>
                          <UserRound aria-hidden className="size-3 shrink-0" />
                          <span className="truncate">{c.assigneeName}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
