ALTER TYPE "public"."automation_kind" ADD VALUE 'consent';--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "consent_asked_at" timestamp with time zone;