"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/core/auth/dal";
import { db } from "@/db";
import { saveAdmissionSettings, testAdmission } from "./client";

// Admin-only; the key is read from the form on the server and never returned or logged.

export interface AdmissionFormState {
  ok?: string;
  error?: string;
}

export async function saveAdmissionAction(_prev: AdmissionFormState, formData: FormData): Promise<AdmissionFormState> {
  await requireRole("admin");
  const r = await saveAdmissionSettings(db, {
    enabled: formData.get("enabled") === "on",
    baseUrl: String(formData.get("baseUrl") ?? ""),
    apiKey: String(formData.get("apiKey") ?? ""),
  });
  revalidatePath("/settings/configuration");
  return r.ok ? { ok: "সেভ হয়েছে।" } : { error: r.error };
}

export async function testAdmissionAction(): Promise<AdmissionFormState> {
  await requireRole("admin");
  const r = await testAdmission(db);
  return r.ok ? { ok: "সংযোগ ঠিক আছে, key কাজ করছে।" } : { error: r.error };
}
