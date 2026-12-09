import Link from "next/link";
import { Suspense } from "react";
import { AlertTriangle, KeyRound, ListChecks, Zap } from "lucide-react";
import { requireRole } from "@/core/auth/dal";
import { listProviderStatus } from "@/core/ai/config";
import { getLastAiError } from "@/core/ai/last-error";
import { formatFull } from "@/lib/format";
import { queueSummary } from "@/core/jobs/queue";
import { db } from "@/db";
import { Alert, Badge, Card, PageHeader, PageShell, StatCard } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { getAdmissionSettings } from "@/core/integrations/admission/client";
import { AdmissionCard } from "./admission-card";
import { ProviderTable, type ProviderView } from "./provider-table";

export const metadata = { title: "Configuration — Saimum CRM" };

export default function ConfigurationPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <Content />
    </Suspense>
  );
}

// Models offered in the picker; any other id can still be typed. The first is the code's default.
const META: Record<ProviderView["provider"], Pick<ProviderView, "label" | "vendor" | "keyUrl" | "models">> = {
  anthropic: { label: "Claude", vendor: "Anthropic", keyUrl: "https://console.anthropic.com/settings/keys", models: ["claude-haiku-5-5", "claude-sonnet-5-5"] },
  openai: { label: "ChatGPT", vendor: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", models: ["gpt-4o-mini", "gpt-4o"] },
  gemini: { label: "Gemini", vendor: "Google", keyUrl: "https://aistudio.google.com/apikey", models: ["gemini-3.8-flash", "gemini-2.5-flash"] },
};

async function Content() {
  await requireRole("admin");
  const { t, num, intl } = await getT();
  const statuses = await listProviderStatus(db);
  const jobs = await queueSummary(db);
  const lastAiError = await getLastAiError(db);
  const admission = await getAdmissionSettings(db);
  const anyActive = statuses.some((s) => s.active && s.hasKey);
  const anyKey = statuses.some((s) => s.hasKey || s.envKey);

  return (
    <PageShell>
      <PageHeader title={t("কনফিগারেশন")} description={t("AI bot (agent) কোন সেবার API key দিয়ে চলবে, এখানে ঠিক করুন।")} />

      <section aria-label={t("মূল সংখ্যা")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<KeyRound className="size-5" />} label={t("Key সেভ করা provider")} value={num(statuses.filter((s) => s.hasKey).length)} hint={t("মোট {n}টির মধ্যে", { n: num(statuses.length) })} />
        <StatCard icon={<Zap className="size-5" />} label={t("bot যে provider ব্যবহার করছে")} value={anyActive ? META[statuses.find((s) => s.active && s.hasKey)!.provider].label : "—"} tone={anyActive ? "success" : undefined} />
        <StatCard icon={<ListChecks className="size-5" />} label={t("পটভূমির কাজ অপেক্ষায়")} value={num(jobs.queued + jobs.running)} />
        <StatCard icon={<AlertTriangle className="size-5" />} label={t("ব্যর্থ কাজ")} value={num(jobs.failed)} tone={jobs.failed > 0 ? "danger" : "success"} />
      </section>

      {!anyKey && <Alert tone="warning">{t("কোনো API key নেই, তাই AI উত্তর বন্ধ আছে। স্বাগত মেসেজ, অফিস সময়ের নোটিস ও keyword মেনু AI ছাড়াই চলে।")}</Alert>}
      {anyKey && !anyActive && <Alert tone="info">{t("কোনো provider ‘চালু’ করা নেই; সার্ভারের .env-এর key (থাকলে) ব্যবহার হবে।")}</Alert>}

      <ProviderTable providers={statuses.map((s) => ({ ...s, ...META[s.provider] }))} />


      {lastAiError && (
        <Alert tone="warning">
          <strong>{t("AI-র শেষ ব্যর্থতা: {time}", { time: formatFull(new Date(lastAiError.at), intl) })}</strong>{" "}
          <span className="break-words">
            ({lastAiError.provider}) {lastAiError.error}
          </span>
          <span className="mt-1 block text-xs">{t("এমন হলে bot উত্তর দেয় না, কথোপকথনে ‘মানুষ দরকার’ চিহ্ন বসে। ‘পরীক্ষা করুন’ চেপে key ও মডেল যাচাই করুন।")}</span>
        </Alert>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">{t("ভর্তি সাইট সংযোগ")}</h2>
          <p className="max-w-prose text-sm text-muted">{t("গ্রাহক নিজের রেজিস্ট্রেশন নম্বর/স্টুডেন্ট আইডি ও মোবাইল দিলে bot ভর্তি সাইট থেকে আবেদনের ধাপ, পেমেন্ট ও বকেয়া জানাবে। key সার্ভারে এনক্রিপ্ট করে রাখা হয়।")}</p>
        </div>
        <AdmissionCard {...admission} />
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">{t("পটভূমির কাজ")}</h2>
          <p className="max-w-prose text-sm text-muted">{t("bot-এর উত্তর, AI আর ফাইল নামানোর কাজ এই তালিকায় জমা থাকে, সার্ভার রিস্টার্ট হলেও হারায় না। ব্যর্থ হলে নিজে থেকে কয়েকবার আবার চেষ্টা হয়।")}</p>
        </div>
        <Card className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            <Badge tone="info">{t("অপেক্ষায় {n}", { n: num(jobs.queued) })}</Badge>
            <Badge tone="brand">{t("চলছে {n}", { n: num(jobs.running) })}</Badge>
            <Badge tone={jobs.failed > 0 ? "danger" : "success"}>{t("{n}টি ব্যর্থ", { n: num(jobs.failed) })}</Badge>
          </div>
          {jobs.recentFailures.length > 0 && (
            <ul className="space-y-1 text-sm text-muted">
              {jobs.recentFailures.map((f) => (
                <li key={f.id}><span className="font-mono">{f.queue}</span>: {f.error ?? "—"}</li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <p className="text-sm text-muted">
        {t("AI যে তথ্য থেকে উত্তর দেয়, সেটা")}{" "}
        <Link href="/settings/knowledge" className="font-semibold text-brand hover:underline">{t("জ্ঞানভান্ডার ও AI")}</Link> {t("পেজে।")}
      </p>
    </PageShell>
  );
}
