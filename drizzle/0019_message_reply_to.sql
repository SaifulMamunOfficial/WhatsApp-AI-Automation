ALTER TABLE "messages" ADD COLUMN "reply_to_external_id" text;--> statement-breakpoint
-- Backfill: WhatsApp messages kept their quoted id only in the raw payload (context.id); Messenger in reply_to.mid.
UPDATE "messages" SET "reply_to_external_id" = COALESCE("raw"->'context'->>'id', "raw"->'reply_to'->>'mid') WHERE "reply_to_external_id" IS NULL AND ("raw"->'context'->>'id' IS NOT NULL OR "raw"->'reply_to'->>'mid' IS NOT NULL);
