import { Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { Info } from "lucide-react";
import { requireRole } from "@/core/auth/dal";
import { db } from "@/db";
import { getT } from "@/lib/i18n/server";
import { channels } from "@/db/schema";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui";
import { ImportForm } from "./import-form";
import { SampleDownload } from "./sample-download";

export const metadata = { title: "CSV import — Saimum CRM" };

export default function ImportPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requireRole("admin");
  const { t } = await getT();
  const wa = await db.select({ id: channels.id, name: channels.name }).from(channels).where(eq(channels.type, "whatsapp")).orderBy(asc(channels.createdAt));

  const sample = [
    ["name", "phone", "tags"],
    ["Rahim Uddin", "01711-000001", "VIP"],
    ["Karim", "+8801811000002", "2026 batch;Dhaka"],
  ];

  return (
    <main className="mx-auto w-full max-w-5xl space-y-5 px-3 py-4 sm:space-y-6 sm:px-8 sm:py-8">
      <PageHeader back={{ href: "/contacts", label: t("কন্টাক্ট") }} title={t("CSV থেকে কন্টাক্ট আমদানি")} description={t("একটা ফাইল থেকে একসাথে অনেক WhatsApp কন্টাক্ট যোগ করুন।")} />

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem] lg:gap-6">
        <div className="min-w-0">{wa.length === 0 ? <Card><EmptyState icon={<Info aria-hidden className="size-8" />} title={t("কোনো WhatsApp চ্যানেল নেই।")} /></Card> : <ImportForm channels={wa} />}</div>

        <aside className="space-y-4 lg:sticky lg:top-4">
          <Card className="space-y-3 p-4">
            <h2 className="text-sm font-bold">{t("ফাইল কেমন হবে")}</h2>
            <div className="overflow-hidden rounded-xl border border-border text-xs">
              <table className="w-full table-fixed">
                <tbody>
                  {sample.map((row, i) => (
                    <tr key={i} className={i === 0 ? "bg-surface-2 font-semibold" : "border-t border-border"}>
                      {row.map((cell, j) => (
                        <td key={j} className="truncate px-2 py-1.5 font-mono">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1.5 text-xs text-muted">
              <li>{t("প্রথম সারিতে কলামের নাম: name, phone, ঐচ্ছিক tags। বাংলায় নাম, মোবাইল, ট্যাগ লিখলেও চলবে।")}</li>
              <li>{t("একাধিক ট্যাগ ; দিয়ে আলাদা করুন।")}</li>
              <li>{t("নম্বর যেকোনো ভাবে: 01711-000001, +8801711000001, ০১৭১১০০০০০১।")}</li>
              <li>{t("যার নাম আগে থেকে আছে, নাম বদলাবে না; শুধু ট্যাগ যোগ হবে।")}</li>
            </ul>
            <SampleDownload />
          </Card>

          <Alert tone="warning">{t("শুধু তাদেরই আমদানি করুন যারা প্রতিষ্ঠানের কাছ থেকে মেসেজ পেতে সম্মত (opt-in)। WhatsApp-এ broadcast পাঠাতে এটা বাধ্যতামূলক।")}</Alert>
        </aside>
      </div>
    </main>
  );
}
