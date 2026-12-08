"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { fieldClass, cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

/**
 * Filters the server-rendered keyword rules in place: each row carries its keywords and reply in
 * data-search, so no rule data is sent twice and the edit forms inside rows keep working.
 */
export function KeywordSearch({ listId }: { listId: string }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState(0);

  function filter(value: string) {
    setQuery(value);
    const q = value.trim().toLowerCase();
    let n = 0;
    document.querySelectorAll<HTMLElement>(`#${listId} [data-search]`).forEach((row) => {
      const hide = q !== "" && !(row.dataset.search ?? "").includes(q);
      row.hidden = hide;
      if (hide) n++;
    });
    setHidden(n);
  }

  const total = typeof document === "undefined" ? 0 : document.querySelectorAll(`#${listId} [data-search]`).length;

  return (
    <div className="space-y-2">
      <label className="relative block">
        <span className="sr-only">{t("নিয়ম খুঁজুন")}</span>
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input type="search" value={query} onChange={(e) => filter(e.target.value)} placeholder={t("keyword বা উত্তরের লেখা দিয়ে খুঁজুন…")} className={cn(fieldClass, "pl-9")} />
      </label>
      {query.trim() !== "" && hidden > 0 && hidden === total && (
        <p role="status" className="rounded-xl bg-surface-2/70 px-3 py-2 text-sm text-muted">{t("এই লেখার সাথে কোনো নিয়ম মেলেনি।")}</p>
      )}
    </div>
  );
}
