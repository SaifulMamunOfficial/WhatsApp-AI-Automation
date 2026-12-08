import { MessagesSquare } from "lucide-react";

/**
 * Full-screen splash shown while the signed-in shell loads (the session check and first data).
 * Pure CSS, no client JS, so it paints with the very first HTML. It follows the saved theme
 * (data-theme is set before first paint) and fades in after a short pause, so a fast load does not
 * flash it. Text is language-neutral: the language cookie cannot be read outside <Suspense>.
 */
export function SplashScreen() {
  return (
    <div role="status" aria-live="polite" className="splash fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-bg px-6">
      <div aria-hidden className="splash-backdrop" />

      <div className="splash-content relative flex flex-col items-center">
        <div className="relative flex size-36 items-center justify-center">
          <span aria-hidden className="splash-ripple" />
          <span aria-hidden className="splash-ripple splash-ripple-late" />
          <span aria-hidden className="splash-tile relative inline-flex size-20 items-center justify-center rounded-[26px] text-logo-glyph">
            <MessagesSquare className="size-10" strokeWidth={2.1} />
            <span className="splash-typing absolute -right-2 -top-2 flex h-6 items-center gap-[3px] rounded-full border border-border bg-surface px-2 shadow-card">
              <i />
              <i />
              <i />
            </span>
          </span>
        </div>

        <p className="mt-4 text-[26px] font-extrabold tracking-tight text-fg">
          Saimum <span className="text-brand">CRM</span>
        </p>
        <p className="mt-1 flex items-center gap-2 text-sm font-medium text-muted">
          <span aria-hidden className="size-2 rounded-full bg-whatsapp-dot" />
          WhatsApp
          <span aria-hidden className="text-border-strong">·</span>
          <span aria-hidden className="size-2 rounded-full bg-messenger-dot" />
          Messenger
        </p>

        <div aria-hidden className="splash-bar mt-8 h-1 w-44 overflow-hidden rounded-full bg-surface-2">
          <span />
        </div>
        <span className="sr-only">Loading</span>
      </div>

      <p aria-hidden className="splash-foot absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-xs font-medium tracking-wide text-muted">
        Saimum Shilpigosthi
      </p>
    </div>
  );
}
