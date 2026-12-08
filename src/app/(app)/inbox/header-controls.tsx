"use client";

import { SlidersHorizontal, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn, fieldClass } from "@/components/ui";
import { assignAction } from "@/core/inbox/actions";
import { useI18n } from "@/lib/i18n/client";

/**
 * The conversation's header: one row (who it is, the main action, "more"), then the toolbar (stage,
 * assignee, order, transfer, tags). On wide screens the toolbar is a second, quiet row; on a phone it
 * hides behind an icon so the messages keep the screen.
 */
export function HeaderBar({ identity, actions, details, alert }: { identity: ReactNode; actions: ReactNode; details: ReactNode; alert?: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <header className="shrink-0 border-b border-border bg-surface">
      <div className="flex items-center gap-1.5 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-2 sm:px-4 lg:pt-2">
        {identity}
        <div className="flex shrink-0 items-center gap-1.5">
          {actions}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={t("বিস্তারিত ও অ্যাকশন")}
            title={t("বিস্তারিত ও অ্যাকশন")}
            className={cn(
              "inline-flex size-10 items-center justify-center rounded-xl border transition-colors md:hidden",
              open ? "border-brand/40 bg-brand-soft text-brand" : "border-border-strong bg-surface text-muted",
            )}
          >
            <SlidersHorizontal aria-hidden className="size-[18px]" />
          </button>
        </div>
      </div>
      <div className={cn("flex-wrap items-center gap-2 border-t border-border px-3 py-2 sm:px-4 md:flex", open ? "flex" : "hidden")}>{details}</div>
      {alert && <div className="px-3 pb-3 sm:px-4">{alert}</div>}
    </header>
  );
}

/** Pick who owns the conversation. It applies as soon as you choose, so there is no separate Set button. */
export function AssignSelect({
  conversationId,
  current,
  currentName,
  options,
}: {
  conversationId: string;
  current: string | null;
  currentName: string | null;
  options: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  return (
    // key: React resets the form after the action, so remount to show the new server value
    <form key={current ?? "none"} action={assignAction} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="conversationId" value={conversationId} />
      <UserRound aria-hidden className="size-4 shrink-0 text-muted" />
      <label htmlFor="assign" className="sr-only">{t("দায়িত্বে কে")}</label>
      <select
        id="assign"
        name="userId"
        defaultValue={current ?? ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={cn(fieldClass, "!h-9 !min-h-0 w-auto max-w-44 !py-0 !pl-2.5 !pr-7 !text-[13px] font-semibold")}
      >
        <option value="">{t("দায়িত্বে কেউ নেই")}</option>
        {options.map((u) => (
          <option key={u.id} value={u.id}>{u.name}</option>
        ))}
        {current && !options.some((u) => u.id === current) && <option value={current}>{currentName}</option>}
      </select>
    </form>
  );
}
