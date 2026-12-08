"use client";

import { Download } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

const SAMPLE = "name,phone,tags\nRahim Uddin,01711-000001,VIP\nKarim,+8801811000002,2026 batch;Dhaka\n";

/** A ready-made CSV to fill in (with a BOM so Excel keeps Bangla names intact). */
export function SampleDownload() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => {
        const url = URL.createObjectURL(new Blob(["﻿" + SAMPLE], { type: "text/csv;charset=utf-8" }));
        const a = Object.assign(document.createElement("a"), { href: url, download: "contacts-sample.csv" });
        a.click();
        URL.revokeObjectURL(url);
      }}
      className={buttonClass("secondary", "sm", "w-full")}
    >
      <Download aria-hidden className="size-4" />
      {t("নমুনা ফাইল নামান")}
    </button>
  );
}
