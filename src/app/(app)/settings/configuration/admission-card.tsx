"use client";

import { CheckCircle2, Globe, Loader2, Pencil, PlugZap, Plus } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Modal } from "@/components/modal";
import { Alert, Badge, Card, EmptyState, Field, buttonClass, cn, fieldClass } from "@/components/ui";
import { saveAdmissionAction, testAdmissionAction, type AdmissionFormState } from "@/core/integrations/admission/actions";
import { useI18n } from "@/lib/i18n/client";

const DEFAULT_URL = "https://academy.saimum.org";

interface Props {
  enabled: boolean;
  baseUrl: string;
  hasKey: boolean;
  keyHint: string | null;
}

/** The connection to the admission site, so the bot can check applications and fees: a table row and a popup to change it. */
export function AdmissionCard(props: Props) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const configured = props.hasKey || !!props.baseUrl;

  const button = (
    <button type="button" onClick={() => setEditing(true)} className={buttonClass("primary", "md")}>
      <Plus aria-hidden className="size-4" />
      {t("সংযোগ যোগ করুন")}
    </button>
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{t("ভর্তি সাইট সংযোগ")}</h2>
          <p className="text-sm text-muted">{t("গ্রাহক নিজের রেজিস্ট্রেশন নম্বর/স্টুডেন্ট আইডি ও মোবাইল দিলে bot ভর্তি সাইট থেকে আবেদনের ধাপ, পেমেন্ট ও বকেয়া জানাবে। key সার্ভারে এনক্রিপ্ট করে রাখা হয়।")}</p>
        </div>
        {!configured && button}
      </div>

      {!configured ? (
        <Card>
          <EmptyState icon={<Globe className="size-6" />} title={t("ভর্তি সাইট এখনো যুক্ত করা হয়নি")} hint={t("সাইটের ঠিকানা আর API key দিন।")} />
          <div className="flex justify-center pb-6">{button}</div>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          {/* Phones: one block. */}
          <div className="space-y-3 p-4 lg:hidden">
            <div className="flex items-start gap-2">
              <SiteCell baseUrl={props.baseUrl} />
              <span className="ml-auto">
                <StatusCell {...props} />
              </span>
            </div>
            <dl className="text-sm">
              <dt className="text-xs text-muted">API key</dt>
              <dd>
                <KeyCell {...props} />
              </dd>
            </dl>
            <RowActions {...props} onEdit={() => setEditing(true)} />
          </div>

          {/* Larger screens: a table, like the AI providers. */}
          <table className="hidden w-full text-sm lg:table">
            <thead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">{t("সাইট")}</th>
                <th scope="col" className="px-4 py-3 font-semibold">API key</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t("অবস্থা")}</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">{t("কাজ")}</th>
              </tr>
            </thead>
            <tbody>
              <tr className={cn("align-top", props.enabled && props.hasKey && "bg-success-soft/40")}>
                <td className="px-4 py-3.5">
                  <SiteCell baseUrl={props.baseUrl} />
                </td>
                <td className="px-4 py-3.5">
                  <KeyCell {...props} />
                </td>
                <td className="px-4 py-3.5">
                  <StatusCell {...props} />
                </td>
                <td className="px-4 py-3.5">
                  <RowActions {...props} onEdit={() => setEditing(true)} alignEnd />
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={editing} onClose={() => setEditing(false)} title={configured ? t("ভর্তি সাইট সংযোগ বদলান") : t("ভর্তি সাইট সংযোগ যোগ করুন")}>
        <AdmissionForm {...props} onDone={() => setEditing(false)} />
      </Modal>
    </section>
  );
}

function SiteCell({ baseUrl }: { baseUrl: string }) {
  const { t } = useI18n();
  return (
    <span className="min-w-0">
      <span className="block break-all font-semibold">{baseUrl || DEFAULT_URL}</span>
      <span className="block text-xs text-muted">{t("ভর্তি সাইট")}</span>
    </span>
  );
}

function KeyCell({ hasKey, keyHint }: Props) {
  const { t } = useI18n();
  if (hasKey) return <span className="font-mono text-[13px]">••••{keyHint ?? ""}</span>;
  return <Badge tone="warning">{t("key নেই")}</Badge>;
}

function StatusCell({ enabled, hasKey }: Props) {
  const { t } = useI18n();
  if (enabled && hasKey)
    return (
      <Badge tone="success" className="whitespace-nowrap">
        <CheckCircle2 aria-hidden className="size-3.5" />
        {t("bot অবস্থা জানাচ্ছে")}
      </Badge>
    );
  if (!hasKey) return <span className="text-xs text-muted">{t("key সেভ করলে চালু করা যাবে")}</span>;
  return <Badge tone="neutral">{t("বন্ধ আছে")}</Badge>;
}

function RowActions({ hasKey, onEdit, alignEnd }: Props & { onEdit: () => void; alignEnd?: boolean }) {
  const { t } = useI18n();
  const [tested, test, testing] = useActionState<AdmissionFormState, FormData>(testAdmissionAction, {});
  return (
    <div className={cn("space-y-1.5", alignEnd && "text-right")}>
      <div className={cn("flex items-center gap-1.5", alignEnd ? "justify-end" : "flex-wrap")}>
        <button type="button" disabled={testing || !hasKey} onClick={() => startTransition(() => test(new FormData()))} className={buttonClass("secondary", "sm")}>
          {testing ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <PlugZap aria-hidden className="size-4" />}
          {testing ? t("পরীক্ষা চলছে…") : t("সংযোগ পরীক্ষা করুন")}
        </button>
        <button type="button" onClick={onEdit} aria-label={t("সম্পাদনা")} title={t("সম্পাদনা")} className={buttonClass("ghost", "sm", "px-2.5")}>
          <Pencil aria-hidden className="size-4" />
        </button>
      </div>
      {tested.ok && <p role="status" className="text-xs font-medium text-success">{t(tested.ok)}</p>}
      {tested.error && <p role="alert" className="break-words text-xs font-medium text-danger">{t(tested.error)}</p>}
    </div>
  );
}

/** Rendered only while the popup is open. */
function AdmissionForm({ enabled, baseUrl, hasKey, keyHint, onDone }: Props & { onDone: () => void }) {
  const { t } = useI18n();
  const [state, save, saving] = useActionState<AdmissionFormState, FormData>(async (prev, fd) => {
    const r = await saveAdmissionAction(prev, fd);
    if (r.ok) onDone();
    return r;
  }, {});
  return (
    <form action={save} className="space-y-4">
      <Field label={t("সাইটের ঠিকানা")}>
        <input name="baseUrl" defaultValue={baseUrl || DEFAULT_URL} className={fieldClass} inputMode="url" autoComplete="off" />
      </Field>
      <Field label={t("API key")} hint={hasKey ? t("সেভ করা আছে (…{hint})। বদলাতে চাইলে নতুনটা লিখুন, নইলে ফাঁকা রাখুন।", { hint: keyHint ?? "" }) : undefined}>
        <input name="apiKey" type="password" className={cn(fieldClass, "font-mono")} autoComplete="off" spellCheck={false} placeholder={hasKey ? "••••••••" : ""} />
      </Field>
      <label className="flex items-start gap-2.5 rounded-xl border border-border p-3 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="mt-0.5 size-4 accent-[var(--brand)]" />
        <span>
          <span className="block font-semibold">{t("চালু")}</span>
          <span className="block text-xs text-muted">{t("গ্রাহক রেজিস্ট্রেশন নম্বর/আইডি ও মোবাইল দিলে bot অবস্থা জানাবে")}</span>
        </span>
      </label>
      {state.error && <Alert tone="danger">{t(state.error)}</Alert>}
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <button type="button" onClick={onDone} className={buttonClass("secondary", "md")}>
          {t("বাতিল করুন")}
        </button>
        <button type="submit" disabled={saving} className={buttonClass("primary", "md")}>
          {saving && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {t("সংরক্ষণ")}
        </button>
      </div>
    </form>
  );
}
