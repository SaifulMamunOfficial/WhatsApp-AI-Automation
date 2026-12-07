"use client";

import { RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/client";

const CHECK_EVERY_MS = 30 * 60_000;

/** True when the person has typed something not yet sent (a reload would lose it). */
function hasUnsavedInput() {
  return Array.from(document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input[type=text], input:not([type])")).some(
    (el) => el.value.trim() !== "" && el.value !== el.defaultValue,
  );
}

/**
 * Installable app support: registers /sw.js (production only) and keeps an installed app current.
 * Every deploy ships a new worker, which takes over at once; this page then reloads itself:
 * straight away if hidden or nothing is being typed, otherwise it shows a small "new version" bar
 * so an unsent reply is never thrown away.
 */
export function PwaUpdater() {
  const { t } = useI18n();
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      // A worker left over from a production test would serve stale dev files: remove it.
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
      return;
    }

    // A page that already had a worker is seeing an update when the controller changes; a first
    // install also changes the controller (clients.claim) and must not reload.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    const reload = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    const onControllerChange = () => {
      if (!hadController) return;
      if (document.visibilityState === "hidden" || !hasUnsavedInput()) reload();
      else setUpdateReady(true);
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let registration: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((r) => (registration = r))
      .catch(() => {});

    // Installed apps can stay open for days: look for a new version now and then, and on return.
    const check = () => registration?.update().catch(() => {});
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  // While the bar is up, reload as soon as the app is put in the background.
  useEffect(() => {
    if (!updateReady) return;
    const onHide = () => {
      if (document.visibilityState === "hidden" && !hasUnsavedInput()) window.location.reload();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [updateReady]);

  if (!updateReady) return null;
  return (
    <div
      role="status"
      className="anim-fade-in fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-border bg-surface p-2 pl-4 shadow-pop lg:bottom-6"
    >
      <p className="min-w-0 flex-1 text-sm font-medium">{t("নতুন সংস্করণ এসেছে।")}</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-brand-fg [background-image:var(--brand-grad)]"
      >
        <RefreshCw aria-hidden className="size-4" />
        {t("রিফ্রেশ করুন")}
      </button>
      <button
        type="button"
        onClick={() => setUpdateReady(false)}
        aria-label={t("পরে")}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-2"
      >
        <X aria-hidden className="size-5" />
      </button>
    </div>
  );
}
