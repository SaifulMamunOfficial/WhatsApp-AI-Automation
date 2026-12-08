"use client";

import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileUp, FlaskConical, Loader2, ShieldCheck, X } from "lucide-react";
import { startTransition, useActionState, useRef, useState } from "react";
import { importContactsAction, type ImportState } from "@/core/contacts/actions";
import { Alert, Card, Field, buttonClass, cn, fieldClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

const MAX_BYTES = 2 * 1024 * 1024;

export function ImportForm({ channels }: { channels: { id: string; name: string }[] }) {
  const { t, num } = useI18n();
  const [state, action, pending] = useActionState<ImportState, FormData>(importContactsAction, {});
  const [file, setFile] = useState<File | null>(null);
  const [dryRun, setDryRun] = useState(true);
  const [optIn, setOptIn] = useState(false);
  const [drag, setDrag] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const r = state.result;
  const tooBig = !!file && file.size > MAX_BYTES;

  // Submit without React's automatic form reset, so the chosen file stays for the real run after a dry run.
  function submit(asDryRun: boolean) {
    const form = formRef.current;
    if (!form || !file || tooBig) return;
    const fd = new FormData(form);
    fd.set("file", file);
    if (asDryRun) fd.set("dryRun", "on");
    else fd.delete("dryRun");
    if (optIn) fd.set("optIn", "on");
    else fd.delete("optIn");
    startTransition(() => action(fd));
  }

  function clearFile() {
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  const size = (n: number) => (n < 1024 * 1024 ? t("{n} KB", { n: num(Math.max(1, Math.round(n / 1024))) }) : t("{n} MB", { n: num(Math.round((n / 1024 / 1024) * 10) / 10) }));

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-6">
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submit(dryRun);
          }}
          className="space-y-5"
        >
          {/* File: a large drop area; the invisible input covers it, so tap, click and drag-and-drop all work. */}
          {file ? (
            <div className={cn("flex items-center gap-3 rounded-2xl border p-3.5", tooBig ? "border-danger bg-danger-soft" : "border-border bg-surface-2")}>
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <FileSpreadsheet aria-hidden className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{file.name}</p>
                <p className={cn("text-xs", tooBig ? "font-semibold text-danger" : "text-muted")}>
                  {size(file.size)}
                  {tooBig && " · " + t("ফাইল ২ MB-এর বেশি")}
                </p>
              </div>
              <button type="button" onClick={clearFile} aria-label={t("ফাইল সরান")} title={t("ফাইল সরান")} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-fg">
                <X aria-hidden className="size-5" />
              </button>
            </div>
          ) : (
            <div
              className={cn(
                "relative flex items-center gap-4 rounded-2xl border-2 border-dashed px-4 py-4 transition-colors focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15 sm:flex-col sm:gap-3 sm:px-6 sm:py-9 sm:text-center",
                drag ? "border-brand bg-brand-soft/60" : "border-border bg-surface-2/40 hover:border-brand/50 hover:bg-brand-soft/30",
              )}
            >
              <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand sm:size-14">
                <FileUp aria-hidden className="size-6 sm:size-7" />
              </span>
              <span className="min-w-0 flex-1 space-y-0.5 sm:flex-none">
                <span className="block text-[15px] font-semibold">{t("CSV ফাইল বেছে নিন")}</span>
                <span className="block text-xs text-muted">
                  <span className="max-sm:hidden">{t("বা এখানে টেনে আনুন")} · </span>
                  {t("সর্বোচ্চ ৫০০০ সারি, ২ MB")}
                </span>
              </span>
              {/* Looks like a button; the invisible file input on top takes the click. */}
              <span aria-hidden className={buttonClass("secondary", "sm", "pointer-events-none max-sm:hidden")}>
                {t("ফাইল বাছুন")}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                aria-label={t("CSV ফাইল")}
                onDragEnter={() => setDrag(true)}
                onDragLeave={() => setDrag(false)}
                onDrop={() => setDrag(false)}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("চ্যানেল বাছুন")}>
              <select name="channelId" className={fieldClass}>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("সবার জন্য একটা ট্যাগ")} hint={t("ঐচ্ছিক")}>
              <input name="extraTag" maxLength={40} placeholder={t("যেমন: ২০২৬ ব্যাচ")} className={fieldClass} />
            </Field>
          </div>

          <div className="space-y-2.5">
            <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors", optIn ? "border-success/40 bg-success-soft" : "border-border hover:bg-surface-2")}>
              <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" />
              <span className="min-w-0 space-y-0.5">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck aria-hidden className="size-4 text-success" />
                  {t("সবাই broadcast পেতে সম্মত")}
                </span>
                <span className="block text-xs text-muted">{t("এই ফাইলের সবাই প্রতিষ্ঠানের মেসেজ পেতে সম্মতি দিয়েছেন। টিক না দিলে তারা broadcast পাবে না।")}</span>
              </span>
            </label>

            <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors", dryRun ? "border-info/40 bg-info-soft" : "border-border hover:bg-surface-2")}>
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" />
              <span className="min-w-0 space-y-0.5">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <FlaskConical aria-hidden className="size-4 text-info" />
                  {t("আগে পরীক্ষা করুন")}
                </span>
                <span className="block text-xs text-muted">{t("ফাইল যাচাই করে ফল দেখায়, কিছু সেভ হয় না।")}</span>
              </span>
            </label>
          </div>

          <button type="submit" disabled={pending || !file || tooBig} className={buttonClass("primary", "md", "w-full sm:w-auto sm:min-w-44")}>
            {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : dryRun ? <FlaskConical aria-hidden className="size-4" /> : <FileUp aria-hidden className="size-4" />}
            {pending ? t("অপেক্ষা করুন…") : dryRun ? t("পরীক্ষা চালান") : t("আমদানি করুন")}
          </button>
        </form>
      </Card>

      {state.error && <Alert tone="danger">{t(state.error)}</Alert>}
      {r?.fatal && <Alert tone="danger">{t(r.fatal)}</Alert>}

      {r && !r.fatal && (
        <Card role="status" className="space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl", r.dryRun ? "bg-info-soft text-info" : "bg-success-soft text-success")}>
              {r.dryRun ? <FlaskConical aria-hidden className="size-5" /> : <CheckCircle2 aria-hidden className="size-5" />}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold">{r.dryRun ? t("পরীক্ষার ফল") : t("আমদানি সম্পন্ন")}</h2>
              <p className="text-sm text-muted">{r.dryRun ? t("কিছু সেভ হয়নি। ঠিক থাকলে এখন আমদানি করুন।") : t("কন্টাক্টগুলো তালিকায় যোগ হয়েছে।")}</p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: t("নতুন কন্টাক্ট"), value: r.created, tone: "text-success" },
              { label: t("আগে থেকে ছিল"), value: r.updated, tone: "text-fg" },
              { label: t("নতুন ট্যাগ"), value: r.tagsCreated, tone: "text-fg" },
              { label: t("একই নম্বর বারবার"), value: r.duplicatesInFile, tone: "text-muted" },
              { label: t("ত্রুটিপূর্ণ সারি"), value: r.errors.length, tone: r.errors.length ? "text-danger" : "text-muted" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-surface-2 px-3 py-2.5">
                <dt className="text-xs text-muted">{s.label}</dt>
                <dd className={cn("text-xl font-bold tabular-nums", s.tone)}>{num(s.value)}</dd>
              </div>
            ))}
          </dl>

          {r.errors.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-danger">
                <AlertTriangle aria-hidden className="size-4" />
                {t("এই সারিগুলো বাদ যাবে")}
              </h3>
              <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border p-2.5 text-xs">
                {r.errors.slice(0, 100).map((e) => (
                  <li key={`${e.line}-${e.message}`}>
                    <span className="font-semibold tabular-nums">{t("সারি {line}:", { line: num(e.line) })}</span> {t(e.message)}
                  </li>
                ))}
                {r.errors.length > 100 && <li className="text-muted">{t("…আরও {n}টি", { n: num(r.errors.length - 100) })}</li>}
              </ul>
            </div>
          )}

          {r.dryRun && (
            <button
              type="button"
              disabled={pending || !file}
              onClick={() => {
                setDryRun(false);
                submit(false);
              }}
              className={buttonClass("primary", "md", "w-full sm:w-auto")}
            >
              {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <FileUp aria-hidden className="size-4" />}
              {t("এখন আমদানি করুন")}
            </button>
          )}
        </Card>
      )}
    </div>
  );
}
