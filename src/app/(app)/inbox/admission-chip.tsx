import { GraduationCap } from "lucide-react";
import { Badge } from "@/components/ui";
import { formatFull } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

type Snap = Record<string, unknown>;
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").join(", ") : "");

/** What the admission site last said about this person (set when they proved who they are in chat). */
export async function AdmissionChip({ kind, snap, checkedAt }: { kind: string; snap: Snap; checkedAt: Date | null }) {
  const { t, intl, num } = await getT();
  const dues = snap.style === "dues" || (snap.style === undefined && kind === "student");
  const parts: string[] = [kind === "student" ? t("শিক্ষার্থী") : kind === "applicant" ? t("আবেদনকারী") : kind.replace(/_/g, " ")];
  const depts = list(snap.departments);
  if (depts) parts.push(depts);
  let tone: "success" | "warning" | "info" = "info";
  if (!dues) {
    if (typeof snap.stageLabel === "string") parts.push(snap.stageLabel);
    if (snap.paymentStatus === "due") {
      parts.push(t("{amount} টাকা বাকি", { amount: num(Number(snap.amountDue) || 0) }));
      tone = "warning";
    } else if (snap.paymentStatus === "paid") {
      parts.push(t("পেমেন্ট সম্পূর্ণ"));
      tone = "success";
    }
  } else {
    const months = Number(snap.months) || 0;
    if (months > 0) {
      parts.push(t("{n} মাস বাকি, {amount} টাকা", { n: num(months), amount: num(Number(snap.amount) || 0) }));
      tone = "warning";
    } else {
      parts.push(t("বকেয়া নেই"));
      tone = "success";
    }
  }
  return (
    <span title={checkedAt ? t("ভর্তি সাইট থেকে যাচাই: {time}", { time: formatFull(new Date(checkedAt), intl) }) : undefined}>
      <Badge tone={tone}>
        <GraduationCap aria-hidden className="size-3.5" />
        {parts.join(" · ")}
      </Badge>
    </span>
  );
}
