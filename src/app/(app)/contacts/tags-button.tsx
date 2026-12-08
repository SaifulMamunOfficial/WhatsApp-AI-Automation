"use client";

import { Tags } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Modal } from "@/components/modal";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

/** On small screens the tag list lives behind this header button instead of below the contacts. */
export function TagsButton({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("ট্যাগ")}
        title={t("ট্যাগ")}
        className={buttonClass("secondary", "md", `max-sm:px-3 ${className ?? ""}`)}
      >
        <Tags aria-hidden className="size-4" />
        <span className="max-sm:hidden">{t("ট্যাগ")}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("ট্যাগ")} size="sm">
        {/* Picking a tag filters the list: close the popup so the result is visible. */}
        <div onClickCapture={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>{children}</div>
      </Modal>
    </>
  );
}
