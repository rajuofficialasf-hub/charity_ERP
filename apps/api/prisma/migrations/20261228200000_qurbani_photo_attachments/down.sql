-- Reverses 20261228200000_qurbani_photo_attachments (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- Refuses while a message carries files, since dropping the column would send a retry without them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "outbound_messages" WHERE "attachments" <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'qurbani_photo_attachments down: messages carry attachments; keep this migration';
  END IF;
END $$;

ALTER TABLE "outbound_messages" DROP CONSTRAINT "outbound_messages_attachments_check";
ALTER TABLE "outbound_messages" DROP COLUMN "attachments";
