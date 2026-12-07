ALTER TABLE "contact_identities" ADD COLUMN "bsuid" text;--> statement-breakpoint
ALTER TABLE "contact_identities" ADD CONSTRAINT "contact_identities_channel_bsuid_unique" UNIQUE("channel_id","bsuid");--> statement-breakpoint
UPDATE "contact_identities" ci SET "bsuid" = ci."external_id" FROM "channels" ch WHERE ch."id" = ci."channel_id" AND ch."type" = 'whatsapp' AND ci."external_id" ~ '^[A-Z]{2}\.[A-Za-z0-9.]+$';
