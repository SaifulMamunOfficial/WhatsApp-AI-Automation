ALTER TABLE "contacts" ADD COLUMN "admission_kind" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "admission_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "admission_checked_at" timestamp with time zone;