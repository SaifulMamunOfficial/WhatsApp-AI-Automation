ALTER TABLE "messages" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
-- Edits that were stored as messages of their own (type "edit"): apply the newest one to the original.
UPDATE "messages" AS o SET
  "body" = e.new_body,
  "edited_at" = e.sent_at
FROM (
  SELECT DISTINCT ON (x."raw"->'edit'->>'original_message_id', x."conversation_id")
    x."conversation_id",
    x."raw"->'edit'->>'original_message_id' AS original_id,
    COALESCE(x."raw"->'edit'->'message'->'text'->>'body', x."raw"->'edit'->'message'->(x."raw"->'edit'->'message'->>'type')->>'caption') AS new_body,
    x."sent_at"
  FROM "messages" x
  WHERE x."type" = 'edit' AND x."raw"->'edit'->>'original_message_id' IS NOT NULL
  ORDER BY x."raw"->'edit'->>'original_message_id', x."conversation_id", x."sent_at" DESC
) AS e
WHERE o."external_id" = e.original_id AND o."conversation_id" = e."conversation_id" AND e.new_body IS NOT NULL;
--> statement-breakpoint
-- Deletions stored the same way (type "revoke").
UPDATE "messages" AS o SET "deleted_at" = r."sent_at"
FROM "messages" r
WHERE r."type" = 'revoke' AND o."external_id" = r."raw"->'revoke'->>'original_message_id' AND o."conversation_id" = r."conversation_id";
