"use client";

import { Loader2 } from "lucide-react";
import { startTransition, useActionState } from "react";
import { Alert, Card, Field, buttonClass, fieldClass } from "@/components/ui";
import { saveAdmissionAction, testAdmissionAction, type AdmissionFormState } from "@/core/integrations/admission/actions";
import { useI18n } from "@/lib/i18n/client";

/** Connection to the admission site, so the bot can check applications and fees. */
export function AdmissionCard({ enabled, baseUrl, hasKey, keyHint }: { enabled: boolean; baseUrl: string; hasKey: boolean; keyHint: string | null }) {
  const { t } = useI18n();
  const [saved, save, saving] = useActionState<AdmissionFormState, FormData>(saveAdmissionAction, {});
  const [tested, test, testing] = useActionState<AdmissionFormState, FormData>(testAdmissionAction, {});
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <form action={save} className="space-y-4">
        <Field label={t("সাইটের ঠিকানা")}>
          <input name="baseUrl" defaultValue={baseUrl || "https://academy.saimum.org"} className={fieldClass} inputMode="url" autoComplete="off" />
        </Field>
        <Field label={t("API key")} hint={hasKey ? t("সেভ করা আছে (…{hint})। বদলাতে চাইলে নতুনটা লিখুন, নইলে ফাঁকা রাখুন।", { hint: keyHint ?? "" }) : undefined}>
          <input name="apiKey" type="password" className={fieldClass} autoComplete="off" placeholder={hasKey ? "••••••••" : ""} />
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4" />
          {t("চালু: গ্রাহক রেজিস্ট্রেশন নম্বর/আইডি ও মোবাইল দিলে bot অবস্থা জানাবে")}
        </label>
        {saved.error && <Alert tone="danger">{t(saved.error)}</Alert>}
        {saved.ok && <Alert tone="success">{t(saved.ok)}</Alert>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className={buttonClass("primary", "md")}>
            {saving && <Loader2 aria-hidden className="size-4 animate-spin" />}
            {t("সেভ করুন")}
          </button>
          <button type="button" disabled={testing || !hasKey} onClick={() => startTransition(() => test(new FormData()))} className={buttonClass("secondary", "md")}>
            {testing && <Loader2 aria-hidden className="size-4 animate-spin" />}
            {t("সংযোগ পরীক্ষা করুন")}
          </button>
        </div>
      </form>
      {tested.error && <Alert tone="danger">{t(tested.error)}</Alert>}
      {tested.ok && <Alert tone="success">{t(tested.ok)}</Alert>}
    </Card>
  );
}
