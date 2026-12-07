"use client";

import { Loader2, Phone } from "lucide-react";
import { useActionState } from "react";
import { Alert, buttonClass } from "@/components/ui";
import { requestNumberAction, type FormState } from "@/core/inbox/actions";
import { useI18n } from "@/lib/i18n/client";

/** For a WhatsApp customer known only by username: send Meta's "share your number" button. */
export function RequestNumber({ conversationId, canSend }: { conversationId: string; canSend: boolean }) {
  const { t } = useI18n();
  const [state, action, pending] = useActionState<FormState, FormData>(requestNumberAction, {});
  return (
    <Alert tone="info">
      <form action={action} className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input type="hidden" name="conversationId" value={conversationId} />
        <span className="min-w-0 flex-1 basis-56">{t("এই গ্রাহক username ব্যবহার করেন, নম্বর লুকানো। নম্বর চাইতে বোতাম পাঠাতে পারেন।")}</span>
        <button type="submit" disabled={pending || !canSend} className={buttonClass("secondary", "sm")}>
          {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Phone aria-hidden className="size-4" />}
          {t("নম্বর চান")}
        </button>
        {state.okAt && !state.error && <span className="w-full text-xs">{t("বোতাম পাঠানো হয়েছে। গ্রাহক চাপলে নম্বর নিজে থেকে যুক্ত হবে।")}</span>}
        {state.error && <span role="alert" className="w-full text-xs font-medium text-danger">{t(state.error)}</span>}
      </form>
    </Alert>
  );
}
