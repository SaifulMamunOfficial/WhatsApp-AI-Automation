import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Upload, Users, X } from "lucide-react";
import { z } from "zod";
import { requireUser } from "@/core/auth/dal";
import { createTagAction, deleteTagAction } from "@/core/contacts/actions";
import { CONTACTS_PAGE_SIZE, listContacts, listTagsWithCounts } from "@/core/contacts/queries";
import { listLifecycleStages } from "@/core/contacts/stages";
import { db } from "@/db";
import { formatListTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Avatar, Card, EmptyState, PageHeader, TagChip, buttonClass, cn, fieldClass } from "@/components/ui";
import { StagePill } from "@/components/stage-pill";
import { ContactFilters } from "./contact-filters";
import { ExportContactsButton } from "./export-contacts-button";
import { TagsButton } from "./tags-button";

export const metadata = { title: "Contacts — Saimum CRM" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const params = z.object({
  q: z.string().max(100).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  stage: z.uuid().optional().catch(undefined),
  channel: z.enum(["whatsapp", "messenger"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
});

export default function ContactsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

const btn = buttonClass("secondary", "sm");

export { TagChip as Chip };

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const { t: tr, num, intl } = await getT();
  const raw = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const p = params.parse({ q: first(raw.q), tag: first(raw.tag), stage: first(raw.stage), channel: first(raw.channel), page: first(raw.page) });

  const [{ items, total, page }, tags, stages] = await Promise.all([
    listContacts(db, { q: p.q, tagId: p.tag, stageId: p.stage, channelType: p.channel, page: p.page }),
    listTagsWithCounts(db),
    listLifecycleStages(db),
  ]);
  const pages = Math.max(1, Math.ceil(total / CONTACTS_PAGE_SIZE));
  const href = (over: Record<string, string | null>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: p.q, tag: p.tag, stage: p.stage, channel: p.channel, ...over })) if (v) sp.set(k, v);
    const qs = sp.toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  };
  const now = new Date();

  const tagsPanel = (
    <div className="space-y-4">
          <ul className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <li key={t.id} className="flex items-center">
                <Link href={`/contacts?tag=${t.id}`} className={cn("rounded-full", p.tag === t.id && "ring-2 ring-brand ring-offset-2 ring-offset-surface")}>
                  <TagChip name={`${t.name} · ${num(t.count)}`} color={t.color} />
                </Link>
                {user.role === "admin" && (
                  <form action={deleteTagAction}>
                    <input type="hidden" name="id" value={t.id} />
                    <button type="submit" title={tr("ট্যাগ মুছুন (কন্টাক্ট মুছবে না)")} aria-label={tr("ট্যাগ মুছুন (কন্টাক্ট মুছবে না)")} className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger">
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </form>
                )}
              </li>
            ))}
            {tags.length === 0 && <li className="text-sm text-muted">{tr("কোনো ট্যাগ নেই।")}</li>}
          </ul>
          <form action={createTagAction} className="space-y-2 border-t border-border pt-4">
            <input name="name" required maxLength={40} aria-label={tr("নতুন ট্যাগ (যেমন: VIP)")} placeholder={tr("নতুন ট্যাগ (যেমন: VIP)")} className={fieldClass} />
            <div className="flex items-center gap-2">
              <input name="color" type="color" defaultValue="#c2410c" className="h-11 w-14 cursor-pointer rounded-xl border border-border-strong bg-surface p-1" aria-label={tr("রং")} />
              <button type="submit" className={cn(buttonClass("secondary", "md"), "flex-1")}>{tr("ট্যাগ বানান")}</button>
            </div>
          </form>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[96rem] space-y-4 px-3 py-4 sm:space-y-6 sm:px-8 sm:py-8">
      <PageHeader
        title={tr("কন্টাক্ট")}
        description={tr("{n}টি কন্টাক্ট", { n: num(total) })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TagsButton className="lg:hidden">{tagsPanel}</TagsButton>
            {user.role === "admin" && (
              <>
                <ExportContactsButton stages={stages} currentFilters={{ q: p.q, stageId: p.stage }} />
                <Link href="/contacts/import" className={buttonClass("secondary", "md", "max-sm:px-3")} aria-label={tr("CSV আমদানি")} title={tr("CSV আমদানি")}>
                  <Upload aria-hidden className="size-4" />
                  <span className="max-sm:hidden">{tr("CSV আমদানি")}</span>
                </Link>
              </>
            )}
          </div>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <Card className="p-3 sm:p-4">
            <ContactFilters
              current={{ q: p.q, tag: p.tag, stage: p.stage, channel: p.channel }}
              stages={stages.map((s) => ({ id: s.id, name: s.name, isDefault: s.isDefault }))}
              tags={tags.map((t) => ({ id: t.id, name: t.name, count: t.count }))}
            />
          </Card>

          <Card className="overflow-hidden">
            {items.length === 0 ? (
              <EmptyState icon={<Users aria-hidden className="size-8" />} title={tr("কোনো কন্টাক্ট নেই।")} />
            ) : (
              <ul className="divide-y divide-border">
                {items.map((c) => {
                  const name = c.name ?? c.identities[0]?.externalId ?? tr("নামহীন");
                  return (
                    <li key={c.id}>
                      <Link href={`/contacts/${c.id}`} className="group flex items-center gap-3 px-3 py-3 transition-colors hover:bg-surface-2 sm:px-4">
                        <Avatar name={name} channel={c.identities[0]?.channelType} src={(() => { const a = c.identities.find((i) => i.hasAvatar); return a ? `/api/avatar/${a.id}` : null; })()} />
                        <div className="min-w-0 flex-1 leading-snug">
                          <div className="flex items-baseline gap-2">
                            <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{name}</p>
                            <span className="shrink-0 text-xs tabular-nums text-muted">{c.lastMessageAt ? formatListTime(c.lastMessageAt, now, intl) : tr("মেসেজ নেই")}</span>
                          </div>
                          {/* One line: the channel is the avatar's badge, so only the number / id is shown here. */}
                          <div className="mt-1 flex min-w-0 items-center gap-2">
                            {c.stageName && <StagePill name={c.stageName} colorKey={c.stageColorKey ?? "slate"} className="shrink-0 !px-2 !py-0 text-[11px]" />}
                            <span className="min-w-0 truncate text-xs text-muted" title={c.identities.map((i) => (i.channelType === "whatsapp" ? "WhatsApp" : "Messenger") + " · " + i.externalId).join(", ")}>
                              {c.identities[0]?.externalId}
                              {c.identities.length > 1 && " +" + num(c.identities.length - 1)}
                            </span>
                          </div>
                          {c.tags.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {c.tags.map((t) => (
                                <TagChip key={t.id} name={t.name} color={t.color} />
                              ))}
                            </div>
                          )}
                        </div>
                        <ChevronRight aria-hidden className="hidden size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 sm:block" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {pages > 1 && (
            <nav aria-label={tr("পাতা {page} / {pages}", { page: num(page), pages: num(pages) })} className="flex items-center justify-between gap-2 text-sm">
              {page > 1 ? (
                <Link href={href({ page: String(page - 1) })} className={btn}><ChevronLeft aria-hidden className="size-4" />{tr("← আগের")}</Link>
              ) : <span />}
              <span className="text-muted">{tr("পাতা {page} / {pages}", { page: num(page), pages: num(pages) })}</span>
              {page < pages ? (
                <Link href={href({ page: String(page + 1) })} className={btn}>{tr("পরের →")}<ChevronRight aria-hidden className="size-4" /></Link>
              ) : <span />}
            </nav>
          )}
        </div>

        <Card className="hidden space-y-4 p-4 sm:p-5 lg:sticky lg:top-4 lg:block">
          <h2 className="text-base font-bold">{tr("ট্যাগ")}</h2>
          {tagsPanel}
        </Card>
      </div>
    </div>
  );
}
