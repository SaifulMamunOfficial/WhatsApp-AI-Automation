"use client";

import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock, Mail } from "lucide-react";
import { useActionState, useState } from "react";
import { Alert, buttonClass, fieldClass } from "@/components/ui";
import { login, type LoginState } from "@/core/auth/actions";
import { useI18n } from "@/lib/i18n/client";

export function LoginForm() {
  const { t } = useI18n();
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);
  const [forgot, setForgot] = useState(false);

  return (
    <form action={action} className="space-y-5">
      <label className="block text-sm">
        <span className="mb-1.5 block font-semibold leading-snug">{t("ইমেইল")}</span>
        <span className="relative block">
          <Mail aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          <input name="email" type="email" autoComplete="username" required autoFocus className={`${fieldClass} !min-h-12 pl-11`} />
        </span>
      </label>
      <div className="text-sm">
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="password" className="font-semibold leading-snug">{t("পাসওয়ার্ড")}</label>
          <button
            type="button"
            onClick={() => setForgot((v) => !v)}
            aria-expanded={forgot}
            aria-controls="forgot-help"
            className="-my-3 inline-flex min-h-11 items-center rounded-lg px-1 text-[13px] font-semibold text-brand transition-colors hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand"
          >
            {t("পাসওয়ার্ড ভুলে গেছেন?")}
          </button>
        </div>
        <span className="relative block">
          <Lock aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className={`${fieldClass} !min-h-12 pl-11 pr-12`} />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? t("পাসওয়ার্ড লুকান") : t("পাসওয়ার্ড দেখান")}
            aria-pressed={show}
            className="absolute right-1 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
          >
            {show ? <EyeOff aria-hidden className="size-[18px]" /> : <Eye aria-hidden className="size-[18px]" />}
          </button>
        </span>
      </div>
      {forgot && (
        <div id="forgot-help" className="anim-fade-in flex gap-3 rounded-xl border border-border bg-brand-soft p-3.5 text-sm leading-relaxed">
          <KeyRound aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
          <p>{t("আপনার অ্যাডমিনকে জানান। তিনি নতুন সাময়িক পাসওয়ার্ড দেবেন, আর প্রথম লগইনে আপনি নিজের পাসওয়ার্ড বানাতে পারবেন।")}</p>
        </div>
      )}
      {state.error && <Alert tone="danger">{t(state.error)}</Alert>}
      <button type="submit" disabled={pending} className={buttonClass("primary", "md", "w-full !min-h-12 !text-base group")}>
        {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
        {pending ? t("অপেক্ষা করুন…") : t("লগইন")}
        {!pending && <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />}
      </button>
    </form>
  );
}
