"use client";

import { Loader2, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useI18n } from "@/lib/i18n/client";
import { inboxHref } from "./inbox-href";
import type { InboxParams } from "./page";

const DELAY_MS = 300;

/**
 * The inbox search box: the list follows what you type (after a short pause), without pressing
 * Enter. It still is a plain GET form, so Enter (or no JavaScript) works as before.
 */
export function LiveSearch({ params }: { params: InboxParams }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const timer = useRef<number | null>(null);
  const last = useRef((params.q ?? "").trim());

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  function go(value: string) {
    const q = value.trim();
    if (q === last.current) return;
    last.current = q;
    // replace, not push: one history entry per search, not one per letter.
    start(() => router.replace(inboxHref(params, { q: q || null }), { scroll: false }));
  }

  const Icon = pending ? Loader2 : Search;
  return (
    <form
      action="/inbox"
      role="search"
      className="relative min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (timer.current) window.clearTimeout(timer.current);
        go(new FormData(e.currentTarget).get("q")?.toString() ?? "");
      }}
    >
      {params.channel && <input type="hidden" name="channel" value={params.channel} />}
      {params.assigned !== "all" && <input type="hidden" name="assigned" value={params.assigned} />}
      {params.status !== "open" && <input type="hidden" name="status" value={params.status} />}
      {params.needs && <input type="hidden" name="needs" value={params.needs} />}
      {params.unreplied && <input type="hidden" name="unreplied" value={params.unreplied} />}
      {params.stage && <input type="hidden" name="stage" value={params.stage} />}
      <Icon aria-hidden className={`pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted ${pending ? "animate-spin" : ""}`} />
      <input
        type="search"
        name="q"
        defaultValue={params.q ?? ""}
        maxLength={100}
        autoComplete="off"
        aria-label={t("কথোপকথন খুঁজুন")}
        placeholder={t("নাম, নম্বর বা মেসেজ")}
        onChange={(e) => {
          const value = e.target.value;
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => go(value), DELAY_MS);
        }}
        className="block min-h-11 w-full rounded-xl border border-border-strong bg-surface pl-10 pr-3 text-[15px] transition-colors placeholder:text-muted/70 hover:border-muted focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15"
      />
    </form>
  );
}
