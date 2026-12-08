"use client";

import { Loader2, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { cn, fieldClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

type Filters = { q?: string; tag?: string; stage?: string; channel?: string };

const DELAY_MS = 300;

/**
 * Contacts search and filters. The list follows as you type or pick (no Search button); it is still
 * a GET form, so Enter and no-JavaScript keep working.
 */
export function ContactFilters({
  current,
  stages,
  tags,
}: {
  current: Filters;
  stages: { id: string; name: string; isDefault: boolean }[];
  tags: { id: string; name: string; count: number }[];
}) {
  const { t, num } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const timer = useRef<number | null>(null);
  const lastQ = useRef((current.q ?? "").trim());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const href = (over: Filters) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...current, ...over })) if (v) sp.set(k, v);
    const qs = sp.toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  };
  // Any change starts again from page 1 (page is simply left out).
  const go = (over: Filters) => start(() => router.replace(href(over), { scroll: false }));
  const search = (value: string) => {
    const q = value.trim();
    if (q === lastQ.current) return;
    lastQ.current = q;
    go({ q: q || undefined });
  };

  const filtered = !!(current.q || current.tag || current.stage || current.channel);
  const select = cn(fieldClass, "!min-h-10 min-w-0 !py-1.5 !pl-3 !pr-1 text-sm font-medium");
  const channelTabs: { value?: string; label: string }[] = [
    { value: undefined, label: t("সব") },
    { value: "whatsapp", label: "WhatsApp" },
    { value: "messenger", label: "Messenger" },
  ];
  const Icon = pending ? Loader2 : Search;

  return (
    <div className="space-y-2.5">
      <form
        action="/contacts"
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          if (timer.current) window.clearTimeout(timer.current);
          search(new FormData(e.currentTarget).get("q")?.toString() ?? "");
        }}
      >
        {current.channel && <input type="hidden" name="channel" value={current.channel} />}
        {current.stage && <input type="hidden" name="stage" value={current.stage} />}
        {current.tag && <input type="hidden" name="tag" value={current.tag} />}
        <Icon aria-hidden className={cn("pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted", pending && "animate-spin")} />
        <input
          type="search"
          ref={input}
          name="q"
          defaultValue={current.q ?? ""}
          maxLength={100}
          autoComplete="off"
          aria-label={t("নাম বা নম্বর খুঁজুন")}
          placeholder={t("নাম বা নম্বর খুঁজুন")}
          onChange={(e) => {
            const value = e.target.value;
            if (timer.current) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => search(value), DELAY_MS);
          }}
          className={cn(fieldClass, "pl-10")}
        />
      </form>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <select aria-label={t("স্টেজ")} value={current.stage ?? ""} onChange={(e) => go({ stage: e.target.value || undefined })} className={cn(select, "sm:!w-44")}>
          <option value="">{t("সব স্টেজ")}</option>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isDefault ? " (" + t("ডিফল্ট") + ")" : ""}
            </option>
          ))}
        </select>
        <select aria-label={t("ট্যাগ")} value={current.tag ?? ""} onChange={(e) => go({ tag: e.target.value || undefined })} className={cn(select, "sm:!w-44")}>
          <option value="">{t("সব ট্যাগ")}</option>
          {tags.map((tg) => (
            <option key={tg.id} value={tg.id}>
              {tg.name} ({num(tg.count)})
            </option>
          ))}
        </select>

        <div role="group" aria-label={t("সব চ্যানেল")} className="col-span-2 flex rounded-xl bg-surface-2 p-1 sm:col-span-1">
          {channelTabs.map((c) => {
            const active = current.channel === c.value;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => go({ channel: c.value })}
                aria-pressed={active}
                className={cn(
                  "inline-flex min-h-8 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold transition-all duration-200 sm:flex-none",
                  active ? "bg-surface text-brand shadow-card" : "text-muted hover:text-fg",
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {filtered && (
          <button
            type="button"
            onClick={() => {
              if (timer.current) window.clearTimeout(timer.current);
              if (input.current) input.current.value = "";
              lastQ.current = "";
              start(() => router.replace("/contacts", { scroll: false }));
            }}
            className="col-span-2 inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-2 text-sm font-semibold text-muted hover:text-brand sm:col-span-1"
          >
            <X aria-hidden className="size-4" />
            {t("ফিল্টার মুছুন")}
          </button>
        )}
      </div>
    </div>
  );
}
