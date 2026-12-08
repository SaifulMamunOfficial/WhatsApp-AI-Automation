"use client";

import { Loader2, Plus, SmilePlus } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { reactAction } from "@/core/inbox/actions";
import { useI18n } from "@/lib/i18n/client";

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const MORE = ["😊", "😍", "🥰", "😁", "🤣", "😎", "🤔", "😅", "😭", "😡", "👏", "🙌", "💪", "👌", "✌️", "🔥", "🎉", "💯", "✅", "❌", "⭐", "🌹", "🤝", "🫶"];
const HOLD_MS = 450;

/**
 * Wraps one message bubble so staff can react to it as in WhatsApp: press and hold it on a phone, or
 * use the smiley that appears beside it on hover. Picking our current emoji again takes it away.
 */
export function Reactable({
  conversationId,
  messageId,
  mine,
  out,
  className,
  children,
}: {
  conversationId: string;
  messageId: string;
  /** Our current reaction on this message ("" for none). */
  mine: string;
  out: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(id);
  }, [error]);

  function close() {
    setOpen(false);
    setMore(false);
  }

  const cancelHold = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  function react(emoji: string) {
    const next = emoji === mine ? "" : emoji;
    setPicked(emoji);
    start(async () => {
      try {
        const res = await reactAction(conversationId, messageId, next);
        if (res.error) setError(res.error);
        else close();
      } catch {
        setError("রিঅ্যাকশন দেওয়া যায়নি।");
      } finally {
        setPicked(null);
      }
    });
  }

  const emojiBtn = (e: string) => (
    <button
      key={e}
      type="button"
      disabled={pending}
      onClick={() => react(e)}
      aria-label={e === mine ? t("রিঅ্যাকশন সরান") + " " + e : e}
      aria-pressed={e === mine}
      className={cn(
        "relative inline-flex size-10 items-center justify-center rounded-full text-[22px] leading-none transition-transform hover:scale-110 hover:bg-surface-2 active:scale-95 disabled:opacity-60",
        e === mine && "bg-brand-soft",
      )}
    >
      {pending && picked === e ? <Loader2 aria-hidden className="size-5 animate-spin text-brand" /> : e}
    </button>
  );

  return (
    <div
      ref={box}
      className={cn("group relative flex items-center gap-1", out ? "flex-row-reverse" : "flex-row", open && "z-20", className)}
      // Press and hold (touch / pen) opens the bar; moving the finger (scrolling) cancels it.
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return;
        held.current = false;
        origin.current = { x: e.clientX, y: e.clientY };
        cancelHold();
        timer.current = window.setTimeout(() => {
          held.current = true;
          navigator.vibrate?.(10);
          setOpen(true);
        }, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const o = origin.current;
        if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > 10) cancelHold();
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => {
        // The long press would otherwise also pop the phone's copy menu.
        if (held.current) e.preventDefault();
      }}
      onClickCapture={(e) => {
        // The finger lifting after a hold must not also follow a link inside the bubble.
        if (held.current) {
          e.preventDefault();
          e.stopPropagation();
          held.current = false;
        }
      }}
    >
      <div className={cn("min-w-0", open && "select-none")}>{children}</div>

      {/* Desktop: a smiley beside the bubble while hovering it (also reachable with the keyboard). */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("রিঅ্যাকশন দিন")}
        title={t("রিঅ্যাকশন দিন")}
        aria-expanded={open}
        className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-surface/90 text-muted opacity-0 shadow-card transition-opacity hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:inline-flex"
      >
        <SmilePlus aria-hidden className="size-[18px]" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t("রিঅ্যাকশন দিন")}
          className={cn(
            "anim-fade-in absolute bottom-full z-30 mb-1.5 rounded-3xl border border-border bg-surface p-1 shadow-pop",
            out ? "right-0" : "left-0",
            more ? "w-[17.5rem]" : "",
          )}
        >
          <div className="flex items-center">
            {QUICK.map(emojiBtn)}
            <button
              type="button"
              onClick={() => setMore((v) => !v)}
              aria-label={t("আরও ইমোজি")}
              aria-expanded={more}
              className="inline-flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
            >
              <Plus aria-hidden className={cn("size-5 transition-transform", more && "rotate-45")} />
            </button>
          </div>
          {more && <div className="grid grid-cols-6 border-t border-border pt-1">{MORE.map(emojiBtn)}</div>}
          {error && (
            <p role="alert" className="max-w-64 px-2 pb-1 pt-0.5 text-xs text-danger">
              {t(error)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
