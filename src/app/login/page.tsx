import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/ui";
import { LanguageIconButton } from "@/components/language-switch";
import { ThemeIconButton } from "@/components/theme-switch";
import { getCurrentUser } from "@/core/auth/session";
import { I18nProvider } from "@/lib/i18n/client";
import { getT } from "@/lib/i18n/server";
import { LoginForm } from "./login-form";
import { PasskeyLogin } from "./passkey-login";

export const metadata = { title: "Sign in — Saimum CRM" };

// Already signed in with a valid session: go to the app.
async function RedirectIfSignedIn() {
  if (await getCurrentUser()) redirect("/");
  return null;
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  );
}

async function LoginContent() {
  const { locale, t } = await getT();
  return (
    <I18nProvider locale={locale}>
      <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-bg px-4 py-16">
        <Suspense>
          <RedirectIfSignedIn />
        </Suspense>

        {/* soft colour mesh: blurred orbs only, no patterns */}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -left-32 -top-32 size-[34rem] rounded-full bg-logo/30 blur-[110px]" />
          <div className="absolute -bottom-40 -right-24 size-[32rem] rounded-full bg-brand/20 blur-[110px]" />
          <div className="absolute right-1/4 top-1/3 size-72 rounded-full bg-messenger-dot/10 blur-[100px]" />
        </div>

        <div className="absolute top-3 right-3 z-10 flex sm:top-5 sm:right-5">
          <LanguageIconButton />
          <ThemeIconButton />
        </div>

        <div className="anim-rise relative w-full max-w-[25rem]">
          <div className="relative overflow-hidden rounded-3xl border border-border bg-surface/90 shadow-pop backdrop-blur-xl">
            <div aria-hidden className="h-1.5 w-full [background-image:var(--brand-grad)]" />
            <div className="p-7 sm:p-9">
              <div className="mb-8 flex items-center gap-3">
                <LogoMark />
                <span className="text-lg font-bold tracking-tight">Saimum CRM</span>
              </div>
              <div className="mb-7 space-y-1.5">
                <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">{t("স্বাগতম")}</h1>
                <p className="text-[15px] text-muted">{t("কাজ শুরু করতে আপনার অ্যাকাউন্টে লগইন করুন।")}</p>
              </div>
              <LoginForm />
              <div className="mt-5">
                <PasskeyLogin />
              </div>
            </div>
          </div>
        </div>
      </main>
    </I18nProvider>
  );
}
