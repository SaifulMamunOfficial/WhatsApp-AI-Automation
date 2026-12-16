import { Suspense } from "react";
import Link from "next/link";
import { requireRole } from "@/core/auth/dal";
import { promptForReview } from "@/core/ai/answer";
import { getAiInstructions } from "@/core/ai/instructions";
import { getBotName } from "@/core/automation/bot-name";
import { getActiveAdmission } from "@/core/integrations/admission/client";
import { ASK_ID, ASK_ID_IMAGE, ASK_MOBILE, NOT_MATCHED, TOO_MANY, UNAVAILABLE } from "@/core/integrations/admission/flow";
import { FORGOT_ASK_DOB, FORGOT_ASK_MOBILE, FORGOT_ASK_NAME, FORGOT_BAD_DOB, FORGOT_NOT_MATCHED, FORGOT_STUDENT } from "@/core/integrations/admission/forgot";
import { db } from "@/db";
import { Card, PageHeader, PageShell, Section } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "How the bot works — Saimum CRM" };

const FIXED_REPLIES = [ASK_ID, ASK_ID_IMAGE, ASK_MOBILE, NOT_MATCHED, TOO_MANY, UNAVAILABLE, FORGOT_ASK_MOBILE, FORGOT_ASK_DOB, FORGOT_BAD_DOB, FORGOT_ASK_NAME, FORGOT_NOT_MATCHED, FORGOT_STUDENT];

export default function BotRulesPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requireRole("admin");
  const { t } = await getT();
  const [botName, instructions, admission] = await Promise.all([getBotName(db), getAiInstructions(db), getActiveAdmission(db)]);
  // Built by the same function the live bot uses, so this text cannot go out of date.
  const prompt = promptForReview(botName, { channel: "whatsapp", instructions, admissionLookup: !!admission });

  const order = [
    t("ভর্তি সাইটের যাচাই (অবস্থা, বকেয়া, ভুলে যাওয়া নম্বর)"),
    t("Keyword উত্তর"),
    t("AI (জ্ঞানভান্ডার থেকে)"),
    t("ছুটি বা অফিস সময়ের বাইরের নোটিস"),
    t("স্বাগত মেসেজ"),
  ];
  const rules = [
    t("কর্মী (CRM, ফোন বা পেজ ইনবক্স থেকে) উত্তর দিলে ওই কথোপকথনে bot থেমে যায়।"),
    t("প্রতিনিধির কাছে পাঠানোর বার্তা এক কথোপকথনে ২৪ ঘণ্টায় একবার যায়।"),
    t("একই keyword উত্তর ১০ মিনিটের মধ্যে দ্বিতীয়বার যায় না।"),
    t("bot ভয়েস মেসেজ শুনতে পারে না, কথোপকথনটা ‘মানুষ দরকার’ চিহ্নিত হয়।"),
    t("গ্রাহকের শেষ মেসেজের ২৪ ঘণ্টা পার হলে bot কিছু পাঠায় না।"),
    t("রেজিস্ট্রেশন নম্বর/আইডি আর মোবাইল নম্বর না মিললে bot কারও ব্যক্তিগত তথ্য বলে না।"),
    t("AI আজকের তারিখ জানে না, শুধু সাল জানে। সময়সীমা পার হলে জ্ঞানভান্ডারের লেখা নিজে বদলাতে হয়।"),
  ];

  return (
    <PageShell>
      <PageHeader title={t("bot কীভাবে কাজ করে")} description={t("bot-এর যেসব নিয়ম সিস্টেমের ভেতরে বাঁধা। এখানে শুধু দেখা যায়; বদলাতে হলে ডেভেলপারকে বলুন।")} />
      <p className="text-sm">
        {t("নিজে বদলাতে পারবেন:")}{" "}
        <Link href="/settings/knowledge" className="font-semibold text-brand hover:underline">{t("জ্ঞানভান্ডার ও AI")}</Link>
        {", "}
        <Link href="/settings/automations" className="font-semibold text-brand hover:underline">{t("অটোমেশন")}</Link>
      </p>
      <Section title={t("উত্তরের ক্রম")} description={t("একটা মেসেজে একটাই উত্তর যায়; ওপরেরটা আগে।")}>
        <Card className="p-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">{order.map((x) => <li key={x}>{x}</li>)}</ol>
        </Card>
      </Section>
      <Section title={t("সবসময়ের নিয়ম")}>
        <Card className="p-4">
          <ul className="list-disc space-y-1.5 pl-5 text-sm">{rules.map((x) => <li key={x}>{x}</li>)}</ul>
        </Card>
      </Section>
      <Section title={t("ভর্তি যাচাইয়ের বাঁধা লেখা")} description={t("গ্রাহক এই লেখাগুলো হুবহু পান।")}>
        <Card className="divide-y divide-border">
          {FIXED_REPLIES.map((x) => <p key={x} className="p-4 text-sm">{x}</p>)}
        </Card>
      </Section>
      <Section title={t("AI-কে দেওয়া পুরো নির্দেশ")} description={t("AI প্রতিটা উত্তরের আগে এই নির্দেশ পায়, সাথে জ্ঞানভান্ডারের লেখা।")}>
        <Card className="p-4">
          <pre className="whitespace-pre-wrap break-words font-sans text-sm">{prompt}</pre>
        </Card>
      </Section>
    </PageShell>
  );
}
