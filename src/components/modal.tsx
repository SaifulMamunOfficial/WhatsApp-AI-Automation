"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "./ui";

/**
 * A popup built on the native <dialog> element: the browser traps focus inside it, closes it on Esc,
 * and dims the page behind. Clicking the dimmed area closes it only while nothing has been typed in it,
 * so a stray click never throws away a half-written form (the X button and Esc still close). Controlled by `open`.
 */
export function Modal({ open, onClose, title, children, size = "md" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; size?: "sm" | "md" | "lg" }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const edited = useRef(false);
  const downOnBackdrop = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      edited.current = false;
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onInput={() => (edited.current = true)}
      onChange={() => (edited.current = true)}
      onPointerDown={(e) => (downOnBackdrop.current = e.target === ref.current)}
      onClick={(e) => {
        // Only a click that both starts and ends on the dimmed backdrop: selecting text and
        // releasing the mouse outside the box is not a click away.
        if (e.target === ref.current && downOnBackdrop.current && !edited.current) onClose();
      }}
      aria-label={title}
      className={cn(
        "m-auto w-[calc(100%-2rem)] rounded-2xl border border-border bg-surface p-0 text-fg shadow-pop backdrop:bg-black/50 backdrop:backdrop-blur-[2px]",
        size === "sm" ? "max-w-sm" : size === "lg" ? "max-w-2xl" : "max-w-lg",
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <h2 className="text-lg font-bold">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t("পপআপ বন্ধ করুন")} className="inline-flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}
