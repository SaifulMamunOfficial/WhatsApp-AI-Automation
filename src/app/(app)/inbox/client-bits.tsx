"use client";

import { ChevronDown, ImagePlus, Loader2, Lock, Mic, Reply, Smile, Paperclip, SendHorizontal, Sparkles, StickyNote, Trash2, X } from "lucide-react";
import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { matchQuickReplies, slashQuery, type QuickReply } from "@/core/inbox/quick-reply-match";
import { useI18n } from "@/lib/i18n/client";
import { aiDraftAction, markReadAction, noteAction, replyAction, stickerAction, voiceAction } from "@/core/inbox/actions";
import { EmojiPicker } from "./emoji-picker";
import { REPLY_PICKED_EVENT, setReplyTarget, useReplyTarget } from "./reply-target";
import type { FormState } from "@/core/inbox/actions";

/** Fired after the person sent something, so the thread jumps to the newest message. */
const SENT_EVENT = "saimum:chat-sent";

/**
 * The scrolling message area. Opens at the newest message; when something new arrives it follows only
 * if you were already near the bottom (it never yanks you away from older messages you are reading).
 * A round button brings you back down.
 */
export function ChatScroller({ trigger, conversationId, children }: { trigger: string; conversationId: string; children: ReactNode }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  const shownFor = useRef<string | null>(null);
  const [away, setAway] = useState(false);

  const toBottom = (smooth = false) => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: smooth ? "smooth" : "auto" });

  useLayoutEffect(() => {
    const opened = shownFor.current !== conversationId;
    shownFor.current = conversationId;
    if (opened || near.current) toBottom();
  }, [trigger, conversationId]);

  // Pictures load after the first paint and make the thread taller: stay pinned if we were at the bottom.
  useEffect(() => {
    if (!content.current) return;
    const ro = new ResizeObserver(() => near.current && toBottom());
    ro.observe(content.current);
    const sent = () => {
      near.current = true;
      toBottom(true);
    };
    window.addEventListener(SENT_EVENT, sent);
    return () => {
      ro.disconnect();
      window.removeEventListener(SENT_EVENT, sent);
    };
  }, []);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          near.current = gap < 160;
          setAway(gap > 400);
        }}
        className="chat-wallpaper scroll-thin h-full overflow-y-auto px-3 pb-4 pt-1 sm:px-[5%] xl:px-[8%]"
      >
        <div ref={content}>{children}</div>
      </div>
      {away && (
        <button
          type="button"
          onClick={() => toBottom(true)}
          aria-label={t("সর্বশেষ মেসেজে যান")}
          title={t("সর্বশেষ মেসেজে যান")}
          className="anim-fade-in absolute bottom-3 right-3 inline-flex size-11 items-center justify-center rounded-full border border-border bg-surface text-muted shadow-pop transition-colors hover:text-fg"
        >
          <ChevronDown aria-hidden className="size-5" />
        </button>
      )}
    </div>
  );
}

/** Marks the conversation read once it is on screen. Rendered only while unread > 0. */
export function MarkRead({ conversationId }: { conversationId: string }) {
  useEffect(() => {
    void markReadAction(conversationId);
  }, [conversationId]);
  return null;
}

const MAX_RECORD_MS = 5 * 60_000;
const RECORD_TYPES = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4", "audio/webm"];
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Voice messages: tap the mic, speak, then send or throw away. The browser's own recorder is used;
 * the server turns Chrome's WebM into the Ogg/Opus WhatsApp expects.
 */
function useVoiceRecorder(conversationId: string, onSent: () => void) {
  const [recording, setRecording] = useState<number | null>(null); // start time
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null);

  const release = () => {
    rec.current?.stream.getTracks().forEach((tr) => tr.stop());
    rec.current = null;
  };
  // Leaving the conversation never leaves the microphone on.
  useEffect(() => release, []);

  const stop = () =>
    new Promise<Blob | null>((resolve) => {
      const r = rec.current;
      if (!r) return resolve(null);
      const done = () => {
        const type = (r.recorder.mimeType || "audio/webm").split(";")[0];
        release();
        resolve(new Blob(r.chunks, { type }));
      };
      if (r.recorder.state === "inactive") return done();
      r.recorder.onstop = done;
      r.recorder.stop();
    });

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mimeType = RECORD_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      recorder.start(250);
      rec.current = { recorder, stream, chunks };
      setElapsed(0);
      setRecording(Date.now());
    } catch {
      release();
      setError("মাইক্রোফোন চালু করা যায়নি। ব্রাউজারে মাইক্রোফোনের অনুমতি দিন।");
    }
  }

  async function cancel() {
    await stop();
    setRecording(null);
  }

  async function send() {
    const length = recording ? Date.now() - recording : 0;
    const blob = await stop();
    setRecording(null);
    if (!blob || length < 1000) return setError("রেকর্ডিং খুব ছোট। মাইক চেপে কথা বলুন, তারপর পাঠান।");
    const form = new FormData();
    form.append("conversationId", conversationId);
    form.append("file", new File([blob], "voice", { type: blob.type }));
    setBusy(true);
    try {
      const res = await voiceAction(form);
      if (res.error) setError(res.error);
      else onSent();
    } catch {
      setError("ভয়েস মেসেজ পাঠানো যায়নি।");
    } finally {
      setBusy(false);
    }
  }

  // The running clock, and a stop at five minutes (sent as is).
  useEffect(() => {
    if (recording === null) return;
    const id = window.setInterval(() => setElapsed(Date.now() - recording), 250);
    return () => window.clearInterval(id);
  }, [recording]);
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  useEffect(() => {
    if (recording !== null && elapsed >= MAX_RECORD_MS) void sendRef.current();
  }, [elapsed, recording]);

  return { recording: recording !== null, elapsed, busy, error, setError, start, cancel, send };
}

const roundBtn = "inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-95 disabled:pointer-events-none disabled:opacity-45";
const primaryRound = cn(roundBtn, "text-brand-fg shadow-[0_2px_8px_rgb(194_65_12/0.3)] [background-image:var(--brand-grad)] hover:brightness-110");
const ghostRound = cn(roundBtn, "text-muted hover:bg-surface-2 hover:text-fg");

export function ReplyForm({
  conversationId,
  disabled,
  quickReplies = [],
  aiAvailable = true,
  aiDisabledReason,
  noteCount = 0,
  lockedText,
  stickers,
}: {
  conversationId: string;
  disabled: boolean;
  quickReplies?: QuickReply[];
  aiAvailable?: boolean;
  aiDisabledReason?: "no_provider" | "no_knowledge";
  noteCount?: number;
  /** Why replies are closed (shown in place of the box, with a way to write a note instead). */
  lockedText?: string;
  /** Stickers that can be sent again; given only for WhatsApp conversations. */
  stickers?: { mediaId: string }[];
}) {
  const { t, num } = useI18n();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [replyState, replyFormAction, replyPending] = useActionState<FormState, FormData>(replyAction, {});
  const [noteState, noteFormAction, notePending] = useActionState<FormState, FormData>(noteAction, {});
  const note = mode === "note";
  const state = note ? noteState : replyState;
  const pending = note ? notePending : replyPending;
  const locked = !note && disabled; // notes can always be written; replies follow the channel's window
  // The message being quoted ("reply to"), picked from a bubble. Not for notes.
  const replyTarget = useReplyTarget(conversationId);
  const quoting = !note && !locked ? replyTarget : null;

  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [picture, setPicture] = useState<{ name: string; problem: string | null } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [canRecord, setCanRecord] = useState(false);
  const [touch, setTouch] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const listId = useId();

  const announceSent = () => window.dispatchEvent(new Event(SENT_EVENT));
  const voice = useVoiceRecorder(conversationId, announceSent);

  // Browser abilities are only known on the client (no hydration mismatch: decided after mount).
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- reading browser capabilities once after mount */
    setCanRecord(typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
    setTouch(window.matchMedia("(pointer: coarse)").matches);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // A successful send clears the box. (Adjusting state while rendering, not in an effect: React's
  // recommended way to reset state when a value changes.)
  const okAt = Math.max(replyState.okAt ?? 0, noteState.okAt ?? 0);
  const [clearedFor, setClearedFor] = useState(0);
  if (okAt && okAt !== clearedFor) {
    setClearedFor(okAt);
    setText("");
    setPicture(null);
    setAiError(null);
  }
  useEffect(() => {
    if (clearedFor) window.dispatchEvent(new Event(SENT_EVENT));
  }, [clearedFor]);
  // A sent reply used up its quote (a note does not).
  useEffect(() => {
    if (replyState.okAt) setReplyTarget(null);
  }, [replyState.okAt]);
  // Picking "Reply" on a message switches to the reply tab and puts the cursor in the box.
  useEffect(() => {
    const picked = () => {
      setMode("reply");
      requestAnimationFrame(() => areaRef.current?.focus());
    };
    window.addEventListener(REPLY_PICKED_EVENT, picked);
    return () => window.removeEventListener(REPLY_PICKED_EVENT, picked);
  }, []);

  // The box grows with the text (up to about six lines), like a chat app.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text, mode]);

  /** Puts the emoji where the cursor is (or replaces the selection), then keeps typing from there. */
  function insertEmoji(e: string) {
    const el = areaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + e + text.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + e.length, start + e.length);
    });
  }

  async function sendSticker(s: { mediaId: string } | { file: File }): Promise<boolean> {
    const form = new FormData();
    form.append("conversationId", conversationId);
    if ("mediaId" in s) form.append("mediaId", s.mediaId);
    else form.append("file", s.file);
    try {
      const res = await stickerAction(form);
      if (res.error) {
        voice.setError(res.error);
        return false;
      }
      announceSent();
      return true;
    } catch {
      voice.setError("স্টিকার পাঠানো যায়নি।");
      return false;
    }
  }

  async function handleAiDraft() {
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await aiDraftAction(conversationId);
      if (res.ok) {
        setText(res.draft);
        requestAnimationFrame(() => areaRef.current?.focus());
      } else {
        setAiError(res.error);
      }
    } catch {
      setAiError(t("এআই খসড়া তৈরিতে সমস্যা হয়েছে।"));
    } finally {
      setAiBusy(false);
    }
  }

  // Typing "/" first (and no space yet) opens the saved-replies menu.
  const query = note ? null : slashQuery(text);
  const slash = query !== null && !dismissed && quickReplies.length > 0;
  const matches = slash ? matchQuickReplies(quickReplies, query) : [];
  const menuOpen = slash && matches.length > 0;
  const current = Math.min(active, Math.max(0, matches.length - 1));

  function insert(r: QuickReply) {
    setText(r.body);
    setDismissed(true);
    requestAnimationFrame(() => areaRef.current?.focus());
  }

  const empty = !text.trim() && !picture;
  const showMic = !note && empty && canRecord;
  const error = voice.error ?? (state.error ? state.error : null);

  // ---- recording: the whole row becomes the recorder ----
  if (voice.recording || voice.busy) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button type="button" onClick={voice.cancel} disabled={voice.busy} aria-label={t("রেকর্ডিং বাতিল করুন")} title={t("রেকর্ডিং বাতিল করুন")} className={cn(ghostRound, "text-danger hover:bg-danger-soft hover:text-danger")}>
            <Trash2 aria-hidden className="size-5" />
          </button>
          <div role="status" className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full bg-surface-2 px-4">
            {voice.busy ? (
              <>
                <Loader2 aria-hidden className="size-4 animate-spin text-muted" />
                <span className="truncate text-sm text-muted">{t("পাঠানো হচ্ছে…")}</span>
              </>
            ) : (
              <>
                <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-danger" />
                <span className="font-semibold tabular-nums">{clock(voice.elapsed)}</span>
                <span className="truncate text-sm text-muted">{t("রেকর্ড হচ্ছে…")}</span>
              </>
            )}
          </div>
          <button type="button" onClick={voice.send} disabled={voice.busy} aria-label={t("ভয়েস মেসেজ পাঠান")} title={t("ভয়েস মেসেজ পাঠান")} className={primaryRound}>
            <SendHorizontal aria-hidden fill="currentColor" className="size-5 translate-x-px" />
          </button>
        </div>
      </div>
    );
  }

  const tab = (value: "reply" | "note", label: ReactNode) => (
    <button
      type="button"
      onClick={() => {
        setMode(value);
        requestAnimationFrame(() => areaRef.current?.focus());
      }}
      aria-pressed={mode === value}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors",
        mode === value ? (value === "note" ? "bg-warning-soft text-warning" : "bg-brand-soft text-brand") : "text-muted hover:bg-surface-2 hover:text-fg",
      )}
    >
      {label}
    </button>
  );

  return (
    <form action={note ? noteFormAction : replyFormAction} className="relative">
      <input type="hidden" name="conversationId" value={conversationId} />
      {quoting && <input type="hidden" name="replyToMessageId" value={quoting.messageId} />}
      {emojiOpen && !locked && (
        <EmojiPicker onEmoji={insertEmoji} stickers={note ? undefined : stickers} onSticker={sendSticker} onClose={() => setEmojiOpen(false)} />
      )}
      {menuOpen && (
        <ul id={listId} role="listbox" aria-label={t("দ্রুত উত্তর")} className="scroll-thin absolute inset-x-0 bottom-full z-10 mb-2 max-h-60 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-pop">
          {matches.map((r, i) => (
            <li key={r.id} id={`${listId}-${i}`} role="option" aria-selected={i === current}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insert(r);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left text-sm ${i === current ? "bg-brand-soft" : "hover:bg-surface-2"}`}
              >
                <span className="shrink-0 font-mono font-semibold text-brand">/{r.shortcut}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{r.body}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mb-1.5 flex items-center gap-1">
        {tab("reply", t("উত্তর"))}
        {tab(
          "note",
          <>
            <StickyNote aria-hidden className="size-3.5" />
            {t("নোট")}
            {noteCount > 0 && <span className="rounded-full bg-warning/15 px-1.5 text-[11px]">{num(noteCount)}</span>}
          </>,
        )}
        <span className="ml-auto hidden truncate pl-2 text-[11px] text-muted lg:block">
          {note ? t("নোট শুধু টিম দেখবে, গ্রাহক নয়।") : locked ? "" : quickReplies.length > 0 ? t("Enter পাঠায় · Shift+Enter নতুন লাইন · / দ্রুত উত্তর") : t("Enter পাঠায় · Shift+Enter নতুন লাইন")}
        </span>
      </div>

      {picture && !note && (
        <div className="mb-1.5 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
          <ImagePlus aria-hidden className="size-4 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate font-medium">{picture.name}</span>
          {picture.problem && <span role="alert" className="text-danger">{t(picture.problem)}</span>}
          <button
            type="button"
            aria-label={t("ছবি সরান")}
            title={t("ছবি সরান")}
            onClick={() => {
              if (fileRef.current) fileRef.current.value = "";
              setPicture(null);
            }}
            className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-danger-soft hover:text-danger"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}

      {quoting && (
        <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-surface-2 py-1.5 pl-2 pr-1">
          <Reply aria-hidden className="size-4 shrink-0 text-brand" />
          <div className="min-w-0 flex-1 rounded-md border-l-4 border-brand/70 bg-surface px-2 py-1 text-[13px]">
            <span className="block text-xs font-semibold text-brand">
              {t("উত্তর দিচ্ছেন")}: {quoting.who}
            </span>
            <span className="line-clamp-2 break-words text-muted">{quoting.preview}</span>
          </div>
          <button
            type="button"
            aria-label={t("উত্তর-উদ্ধৃতি বাতিল করুন")}
            title={t("উত্তর-উদ্ধৃতি বাতিল করুন")}
            onClick={() => {
              setReplyTarget(null);
              requestAnimationFrame(() => areaRef.current?.focus());
            }}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-fg"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      )}

      {locked && lockedText ? (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-warning/30 bg-warning-soft px-3 py-2.5 sm:flex-nowrap sm:px-4">
          <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
            <Lock className="size-[18px]" />
          </span>
          <p className="min-w-0 flex-1 basis-[calc(100%-3rem)] text-sm leading-snug text-fg sm:basis-auto">{lockedText}</p>
          <button
            type="button"
            onClick={() => {
              setMode("note");
              requestAnimationFrame(() => areaRef.current?.focus());
            }}
            className="ml-auto inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-warning/40 bg-surface px-4 text-sm font-semibold text-fg transition-colors hover:bg-surface-2"
          >
            <StickyNote aria-hidden className="size-4 text-warning" />
            {t("নোট লিখুন")}
          </button>
        </div>
      ) : (
      <div className="flex items-end gap-1.5 sm:gap-2">
        {/* key: choosing again after a send starts from an empty file box */}
        <input
          key={clearedFor}
          ref={fileRef}
          type="file"
          name="file"
          accept="image/jpeg,image/png"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          disabled={locked || pending || note}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return setPicture(null);
            const problem = f.type !== "image/jpeg" && f.type !== "image/png" ? "শুধু JPEG বা PNG ছবি পাঠানো যায়।" : f.size > 5 * 1024 * 1024 ? "ছবি ৫ MB-এর বেশি হতে পারবে না।" : null;
            setPicture({ name: f.name, problem });
          }}
        />
        {/* WhatsApp's layout: one pill holding the text and its tools, then one round button that is
            the mic while the box is empty and Send as soon as something is typed or attached. */}
        <div
          className={cn(
            "flex min-h-12 min-w-0 flex-1 items-end rounded-3xl border pl-1 pr-1 shadow-card transition-colors focus-within:ring-4",
            note ? "border-warning/40 bg-warning-soft focus-within:ring-warning/15" : "border-border bg-surface focus-within:border-brand/60 focus-within:ring-brand/10",
            locked && "opacity-60",
          )}
        >
          <button
            type="button"
            data-emoji-toggle
            disabled={locked || pending}
            onClick={() => setEmojiOpen((o) => !o)}
            aria-expanded={emojiOpen}
            aria-label={stickers && !note ? t("ইমোজি ও স্টিকার") : t("ইমোজি")}
            title={stickers && !note ? t("ইমোজি ও স্টিকার") : t("ইমোজি")}
            className={cn("mb-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40", emojiOpen ? "text-brand" : "text-muted")}
          >
            <Smile aria-hidden className="size-[22px]" />
          </button>
          <textarea
            ref={areaRef}
            name={note ? "body" : "text"}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setActive(0);
              setDismissed(false);
            }}
            role="combobox"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? listId : undefined}
            aria-activedescendant={menuOpen ? `${listId}-${current}` : undefined}
            aria-autocomplete="list"
            rows={1}
            // The pill around it shows focus; the global :focus-visible outline would draw a second box.
            style={{ outline: "none" }}
            maxLength={note ? 5000 : 2000}
            required={!picture}
            disabled={locked || pending}
            aria-label={note ? t("নতুন নোট") : t("উত্তর লিখুন")}
            placeholder={note ? t("অভ্যন্তরীণ নোট (গ্রাহক দেখবেন না)") : locked ? t("এখন উত্তর দেওয়া যাবে না") : t("মেসেজ লিখুন")}
            className="block max-h-40 min-h-[42px] w-full resize-none bg-transparent py-2.5 pl-1 text-[15px] leading-snug text-fg outline-none placeholder:text-muted/80"
            onKeyDown={(e) => {
              if (menuOpen) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((current + 1) % matches.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((current - 1 + matches.length) % matches.length);
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  insert(matches[current]);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setDismissed(true);
                  return;
                }
              }
              if (e.key === "Escape" && quoting) {
                e.preventDefault();
                setReplyTarget(null);
                return;
              }
              // On a phone Enter makes a new line (as in WhatsApp); the send button sends.
              if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (text.trim() || picture) e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {!note && (
            <button
              type="button"
              disabled={locked || pending || aiBusy || !aiAvailable}
              onClick={handleAiDraft}
              aria-label={t("AI খসড়া")}
              title={
                !aiAvailable
                  ? aiDisabledReason === "no_knowledge"
                    ? t("জ্ঞানভাণ্ডার খালি থাকায় AI খসড়া নিষ্ক্রিয়")
                    : t("AI প্রোভাইডার না থাকায় খসড়া নিষ্ক্রিয়")
                  : t("AI দিয়ে উত্তরের খসড়া লিখুন (সরাসরি পাঠানো হবে না)")
              }
              className="mb-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-brand transition-colors hover:bg-brand-soft disabled:text-muted disabled:opacity-40"
            >
              {aiBusy ? <Loader2 aria-hidden className="size-[18px] animate-spin" /> : <Sparkles aria-hidden className="size-[18px]" />}
            </button>
          )}
          {!note && (
            <button type="button" disabled={locked || pending} onClick={() => fileRef.current?.click()} aria-label={t("ছবি জুড়ুন")} title={t("ছবি জুড়ুন")} className="mb-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40">
              <Paperclip aria-hidden className="size-5 -rotate-45" />
            </button>
          )}
        </div>

        {showMic ? (
          <button type="button" onClick={voice.start} disabled={locked} aria-label={t("ভয়েস মেসেজ রেকর্ড করুন")} title={t("ভয়েস মেসেজ রেকর্ড করুন")} className={cn(primaryRound, "size-12")}>
            <Mic aria-hidden className="size-[22px]" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={locked || pending || empty || !!picture?.problem}
            aria-label={note ? t("নোট যোগ করুন") : t("পাঠান")}
            title={note ? t("নোট যোগ করুন") : t("পাঠান")}
            className={note ? cn(roundBtn, "size-12 bg-warning text-white hover:brightness-110 dark:text-[#111b21]") : cn(primaryRound, "size-12")}
          >
            {pending ? (
              <Loader2 aria-hidden className="size-5 animate-spin" />
            ) : note ? (
              <StickyNote aria-hidden className="size-[22px]" />
            ) : (
              <SendHorizontal aria-hidden fill="currentColor" className="size-[22px] translate-x-px" />
            )}
          </button>
        )}
      </div>
      )}

      {aiError && (
        <div role="alert" className="mt-1.5 flex items-center justify-between rounded-lg bg-danger-soft px-3 py-1.5 text-xs text-danger">
          <span>{t(aiError)}</span>
          <button type="button" onClick={() => setAiError(null)} aria-label={t("বন্ধ করুন")} className="ml-2 inline-flex size-6 items-center justify-center rounded hover:bg-danger/10">
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 flex items-start gap-2 px-1 text-sm text-danger">
          <span className="min-w-0 flex-1">{t(error)}</span>
          {voice.error && (
            <button type="button" onClick={() => voice.setError(null)} aria-label={t("বন্ধ করুন")} className="inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-danger/10">
              <X aria-hidden className="size-3.5" />
            </button>
          )}
        </p>
      )}
    </form>
  );
}
