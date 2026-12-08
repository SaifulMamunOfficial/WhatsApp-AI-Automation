"use client";

import { BellRing, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

// Alerts staff, on any page, when the bot hands a conversation to a person ("needs a human").
// Listens to the same SSE stream as the inbox; the event carries only the conversation id.
// - Always: a short sound and an in-page card with a link to the conversation.
// - When the tab is in the background and the browser allows it: a system notification.
// Works while the CRM is open (a tab or the installed app); nothing is sent to a closed app.

const ASKED_KEY = "needs-human-alert-asked";
const MAX_CARDS = 3;

function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    // Two short rising tones.
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      const start = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.15, start);
      osc.start(start);
      osc.stop(start + 0.14);
    });
    setTimeout(() => void ctx.close(), 800);
  } catch {
    /* sound is optional (blocked before the first click, or not supported) */
  }
}

const canNotify = () => typeof window !== "undefined" && "Notification" in window;
// Offer browser notifications once, if the browser has not been asked yet (read on the client only).
const shouldAsk = () => canNotify() && Notification.permission === "default" && !localStorage.getItem(ASKED_KEY);
const noSubscribe = () => () => {};

export function NeedsHumanAlert() {
  const { t } = useI18n();
  const router = useRouter();
  const [cards, setCards] = useState<string[]>([]);
  const canAsk = useSyncExternalStore(noSubscribe, shouldAsk, () => false);
  const [answered, setAnswered] = useState(false);
  const askPermission = canAsk && !answered;

  useEffect(() => {
    const es = new EventSource("/api/inbox/stream");
    es.onmessage = (e) => {
      let event: { conversationId?: unknown; needsHuman?: unknown };
      try {
        event = JSON.parse(e.data);
      } catch {
        return;
      }
      if (event.needsHuman !== true || typeof event.conversationId !== "string") return;
      const id = event.conversationId;
      beep();
      setCards((list) => [id, ...list.filter((x) => x !== id)].slice(0, MAX_CARDS));
      if (document.hidden && canNotify() && Notification.permission === "granted") {
        try {
          const n = new Notification(t("একজন গ্রাহকের মানুষ দরকার"), { body: t("bot উত্তর দিতে পারেনি। খুলে উত্তর দিন।"), tag: `needs-human-${id}`, icon: "/icons/icon-192.png" });
          n.onclick = () => {
            window.focus();
            router.push(`/inbox?c=${id}`);
            n.close();
          };
        } catch {
          /* some mobile browsers only allow notifications through a service worker */
        }
      }
    };
    return () => es.close();
  }, [router, t]);

  const dismiss = (id: string) => setCards((list) => list.filter((x) => x !== id));

  function answerPermission(enable: boolean) {
    localStorage.setItem(ASKED_KEY, "1");
    setAnswered(true);
    if (enable && canNotify()) void Notification.requestPermission();
  }

  if (cards.length === 0 && !askPermission) return null;

  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:w-96 lg:bottom-5">
      {cards.map((id) => (
        <div key={id} role="alert" className="pointer-events-auto flex w-full items-start gap-3 rounded-2xl border border-danger/40 bg-surface p-3.5 shadow-lg">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-danger-soft text-danger">
            <UserRound aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-sm font-semibold">{t("একজন গ্রাহকের মানুষ দরকার")}</p>
              <p className="text-xs text-muted">{t("bot উত্তর দিতে পারেনি। খুলে উত্তর দিন।")}</p>
            </div>
            <Link href={`/inbox?c=${id}`} onClick={() => dismiss(id)} className={buttonClass("primary", "sm")}>
              {t("কথোপকথন খুলুন")}
            </Link>
          </div>
          <button type="button" onClick={() => dismiss(id)} aria-label={t("বন্ধ করুন")} title={t("বন্ধ করুন")} className="-m-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg">
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ))}

      {askPermission && (
        <div role="region" aria-label={t("সতর্কবার্তা")} className="pointer-events-auto flex w-full items-start gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-lg">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <BellRing aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-sm font-semibold">{t("মানুষ দরকার হলে সতর্কবার্তা পান")}</p>
              <p className="text-xs text-muted">{t("অন্য ট্যাবে থাকলেও bot না পারলে নোটিফিকেশন আসবে।")}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => answerPermission(true)} className={buttonClass("primary", "sm")}>
                {t("চালু করুন")}
              </button>
              <button type="button" onClick={() => answerPermission(false)} className={buttonClass("secondary", "sm")}>
                {t("এখন নয়")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
