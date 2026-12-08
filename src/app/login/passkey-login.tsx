"use client";

import { Fingerprint, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Alert, buttonClass } from "@/components/ui";
import { passkeyLoginAction, passkeyLoginOptionsAction } from "@/core/auth/passkey-actions";
import { useI18n } from "@/lib/i18n/client";

/** "Sign in with fingerprint": WebAuthn passkey, shown only where the browser supports it. */
export function PasskeyLogin() {
  const { t } = useI18n();
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);
  if (!supported) return null;

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const optionsJSON = await passkeyLoginOptionsAction();
      const response = await startAuthentication({ optionsJSON });
      const r = await passkeyLoginAction(response);
      if (r.ok) {
        window.location.assign("/");
        return;
      }
      setError(r.error);
    } catch (e) {
      // Cancelled or timed out in the device prompt.
      setError(e instanceof Error && e.name === "NotAllowedError" ? "আঙুলের ছাপ দিয়ে লগইন বাতিল হয়েছে।" : "এই ডিভাইস দিয়ে লগইন করা যায়নি।");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted">
        <span aria-hidden className="h-px flex-1 bg-border" />
        {t("অথবা")}
        <span aria-hidden className="h-px flex-1 bg-border" />
      </div>
      <button type="button" onClick={signIn} disabled={busy} className={buttonClass("secondary", "md", "w-full !min-h-12")}>
        {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Fingerprint aria-hidden className="size-5 text-brand" />}
        {t("আঙুলের ছাপ দিয়ে লগইন")}
      </button>
      {error && <Alert tone="danger">{t(error)}</Alert>}
    </div>
  );
}
