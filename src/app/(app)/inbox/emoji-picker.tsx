"use client";

import { Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

// A small built-in picker (no library): the emoji people actually use in support chats, grouped,
// with the last few you picked first. Stickers are WhatsApp-only and come from the stickers already
// stored (sent or received), plus "add" for a new .webp file.

const GROUPS: { label: string; emoji: string }[] = [
  { label: "মুখ", emoji: "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😊 😇 🥰 😍 🤩 😘 😋 😜 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😌 😴 😷 🤒 😎 🥳 😕 😟 🙁 😮 😲 😳 🥺 😢 😭 😱 😤 😡 🙄 😬 🤝" },
  { label: "হাত", emoji: "👍 👎 👌 ✌️ 🤞 🤟 👋 🙌 👏 🙏 💪 ☝️ 👆 👇 👉 👈 ✋ 🤚 ✍️ 🫶" },
  { label: "ভালোবাসা", emoji: "❤️ 🧡 💛 💚 💙 💜 🤍 🖤 💔 💕 💖 💗 💯 ✨ ⭐ 🌟 🔥 🎉 🎊 🎁 🌹 🌸 💐" },
  { label: "জিনিস", emoji: "📚 📖 ✏️ 📝 🎓 🏫 🎨 🖌️ 🎭 🎵 🎤 🎹 📅 ⏰ 📞 📱 💻 📍 🏠 🚌 💰 💵 🧾 📦 ☕ 🍰" },
  { label: "চিহ্ন", emoji: "✅ ☑️ ✔️ ❌ ❗ ❓ ⚠️ ℹ️ 🔔 📢 👉 ➡️ ⬅️ ⬆️ ⬇️ 🔄 ⏳ 🆕 🆗 🔝 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣" },
];
const RECENT_KEY = "emoji-recent";

export function EmojiPicker({
  onEmoji,
  stickers,
  onSticker,
  onClose,
}: {
  onEmoji: (e: string) => void;
  /** Present only where stickers can be sent (WhatsApp). */
  stickers?: { mediaId: string }[];
  onSticker?: (s: { mediaId: string } | { file: File }) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"emoji" | "sticker">("emoji");
  const [recent, setRecent] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const onClose = () => closeRef.current();
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage once after mount
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]").slice(0, 16));
    } catch {}
    // Esc or a tap outside closes it.
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!box.current?.contains(target) && !target.closest("[data-emoji-toggle]")) onClose();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", down);
    };
  }, []);

  function pick(e: string) {
    onEmoji(e);
    const next = [e, ...recent.filter((x) => x !== e)].slice(0, 16);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  }

  async function sendSticker(key: string, s: { mediaId: string } | { file: File }) {
    if (!onSticker || busy) return;
    setBusy(key);
    const ok = await onSticker(s);
    setBusy(null);
    if (ok) onClose();
  }

  const groups = recent.length ? [{ label: "সাম্প্রতিক", list: recent }, ...GROUPS.map((g) => ({ label: g.label, list: g.emoji.split(" ") }))] : GROUPS.map((g) => ({ label: g.label, list: g.emoji.split(" ") }));
  const tabBtn = (value: "emoji" | "sticker", label: string) => (
    <button
      type="button"
      onClick={() => setTab(value)}
      aria-pressed={tab === value}
      className={cn("h-8 rounded-full px-3 text-xs font-semibold transition-colors", tab === value ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface-2 hover:text-fg")}
    >
      {label}
    </button>
  );

  return (
    <div ref={box} role="dialog" aria-label={stickers ? t("ইমোজি ও স্টিকার") : t("ইমোজি")} className="anim-fade-in absolute bottom-full left-0 z-20 mb-2 w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-surface shadow-pop">
      {stickers && (
        <div className="flex gap-1 border-b border-border px-2 py-1.5">
          {tabBtn("emoji", t("ইমোজি"))}
          {tabBtn("sticker", t("স্টিকার"))}
        </div>
      )}

      {tab === "emoji" ? (
        <div className="scroll-thin max-h-64 overflow-y-auto p-2">
          {groups.map((g) => (
            <section key={g.label} className="mb-1.5">
              <h3 className="px-1.5 pb-0.5 pt-1 text-[11px] font-semibold text-muted">{t(g.label)}</h3>
              <div className="grid grid-cols-8 gap-0.5">
                {g.list.map((e, i) => (
                  <button
                    key={`${e}-${i}`}
                    type="button"
                    onClick={() => pick(e)}
                    aria-label={e}
                    className="inline-flex aspect-square items-center justify-center rounded-lg text-[22px] leading-none transition-transform hover:bg-surface-2 active:scale-90"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="scroll-thin max-h-64 overflow-y-auto p-2">
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!!busy}
              title={t("নতুন স্টিকার (512×512 WebP)")}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-strong text-xs font-semibold text-muted hover:border-brand hover:text-brand"
            >
              {busy === "file" ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Plus aria-hidden className="size-5" />}
              {t("নতুন")}
            </button>
            {stickers?.map((s) => (
              <button
                key={s.mediaId}
                type="button"
                disabled={!!busy}
                onClick={() => sendSticker(s.mediaId, s)}
                aria-label={t("এই স্টিকার পাঠান")}
                className="relative flex aspect-square items-center justify-center rounded-xl p-1 transition-transform hover:bg-surface-2 active:scale-95 disabled:opacity-60"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- private, signed-in media route */}
                <img src={`/api/media/${s.mediaId}`} alt="" loading="lazy" className="size-full object-contain" />
                {busy === s.mediaId && <Loader2 aria-hidden className="absolute size-6 animate-spin text-brand" />}
              </button>
            ))}
          </div>
          {!stickers?.length && <p className="px-1 pt-2 text-xs text-muted">{t("এখনো কোনো স্টিকার নেই। গ্রাহকের পাঠানো স্টিকার এখানে জমা হয়, বা নতুন WebP যোগ করুন।")}</p>}
          <input
            ref={fileRef}
            type="file"
            accept="image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void sendSticker("file", { file: f });
            }}
          />
        </div>
      )}
    </div>
  );
}
