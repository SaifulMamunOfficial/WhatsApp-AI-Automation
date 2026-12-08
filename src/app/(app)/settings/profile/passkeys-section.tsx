"use client";

import { Fingerprint, Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { Alert, Card, Field, buttonClass, fieldClass } from "@/components/ui";
import { deletePasskeyAction, passkeyRegisterAction, passkeyRegisterOptionsAction } from "@/core/auth/passkey-actions";
import { useI18n } from "@/lib/i18n/client";

export interface PasskeyRow {
  id: string;
  name: string;
  created: string;
  lastUsed: string | null;
}

/** Profile card: add this device's fingerprint/face sign-in, or remove a device. */
export function PasskeysSection({ passkeys }: { passkeys: PasskeyRow[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [supported, setSupported] = useState(true);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, startRemove] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg({});
    try {
      const opts = await passkeyRegisterOptionsAction();
      if (!opts.ok) {
        setMsg({ error: opts.error });
      } else {
        const response = await startRegistration({ optionsJSON: opts.options });
        const r = await passkeyRegisterAction(response, name);
        if (r.ok) {
          setName("");
          setMsg({ ok: "এই ডিভাইস যোগ হয়েছে। এখন আঙুলের ছাপ দিয়ে লগইন করা যাবে।" });
          router.refresh();
        } else setMsg({ error: r.error });
      }
    } catch (err) {
      const n = err instanceof Error ? err.name : "";
      setMsg({ error: n === "InvalidStateError" ? "এই ডিভাইস আগেই যোগ করা আছে।" : n === "NotAllowedError" ? "বাতিল হয়েছে।" : "ডিভাইস যাচাই করা যায়নি। আবার চেষ্টা করুন।" });
    }
    setBusy(false);
  }

  function remove(id: string, label: string) {
    if (!window.confirm(t("\"{name}\" সরাবেন? ওই ডিভাইসে আঙুলের ছাপ দিয়ে আর লগইন হবে না।", { name: label }))) return;
    startRemove(async () => {
      const r = await deletePasskeyAction(id);
      setMsg(r.ok ? { ok: "ডিভাইস সরানো হয়েছে।" } : { error: r.error });
      router.refresh();
    });
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <Fingerprint aria-hidden className="size-5" />
        </span>
        <div>
          <h2 className="text-base font-bold">{t("আঙুলের ছাপ দিয়ে লগইন")}</h2>
          <p className="text-sm text-muted">{t("ফোন বা ল্যাপটপের আঙুলের ছাপ, মুখ বা স্ক্রিন-লক দিয়ে পাসওয়ার্ড ছাড়াই লগইন করুন। প্রতিটা ডিভাইসে একবার যোগ করতে হয়।")}</p>
        </div>
      </div>

      {passkeys.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {passkeys.map((pk) => (
            <li key={pk.id} className="flex items-center gap-3 px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{pk.name}</p>
                <p className="text-xs text-muted">
                  {t("যোগ হয়েছে {time}", { time: pk.created })}
                  {pk.lastUsed && " · " + t("শেষ ব্যবহার {time}", { time: pk.lastUsed })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(pk.id, pk.name)}
                disabled={removing}
                aria-label={t("\"{name}\" সরান", { name: pk.name })}
                className={buttonClass("ghost", "sm", "size-11 !px-0 hover:!text-danger")}
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {supported ? (
        <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t("এই ডিভাইসের নাম")}>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder={t("যেমন: আমার ফোন")} className={fieldClass} />
            </Field>
          </div>
          <button type="submit" disabled={busy} className={buttonClass("primary", "md")}>
            {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Plus aria-hidden className="size-4" />}
            {t("এই ডিভাইস যোগ করুন")}
          </button>
        </form>
      ) : (
        <Alert tone="info">{t("এই ব্রাউজারে আঙুলের ছাপ দিয়ে লগইন সমর্থিত নয়।")}</Alert>
      )}
      {msg.ok && <p role="status" className="text-sm text-success">{t(msg.ok)}</p>}
      {msg.error && <Alert tone="danger">{t(msg.error)}</Alert>}
    </Card>
  );
}
