"use client";

import { Check, Loader2 } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

const SavedContext = createContext(false);

/**
 * A settings form that tells you what happened: its button shows "Saving…" while the server works,
 * then a green "Saved" for a few seconds. resetKey remounts the fields when the saved values
 * change (React resets uncontrolled inputs after an action), while this wrapper keeps its state.
 */
export function SaveForm({ action, resetKey, className, children }: { action: (formData: FormData) => Promise<void>; resetKey: string; className?: string; children: ReactNode }) {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function run(formData: FormData) {
    setSaved(false);
    await action(formData);
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 3500);
  }

  return (
    <form action={run} className={className}>
      <SavedContext.Provider value={saved}>
        <div key={resetKey} className="contents">
          {children}
        </div>
      </SavedContext.Provider>
    </form>
  );
}

/** The submit button of a SaveForm: spinner while saving, a "Saved" note after. */
export function SaveButton({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pending } = useFormStatus();
  const saved = useContext(SavedContext);
  return (
    <div className="flex items-center gap-3">
      {saved && !pending && (
        <span role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-success">
          <Check aria-hidden className="size-4" />
          {t("সংরক্ষিত হয়েছে")}
        </span>
      )}
      <button type="submit" disabled={pending} className={buttonClass("primary", "md")}>
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {pending ? t("সংরক্ষণ হচ্ছে…") : children}
      </button>
    </div>
  );
}
