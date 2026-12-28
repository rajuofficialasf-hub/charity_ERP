-- Reverses 20261228100000_qurbani_donors (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- Nothing of a donor is lost here: it refuses while an import, a placed or cancelled donor or a
-- donor's unreadable contact is kept, since a re-apply would then place a donor twice or bring a
-- cancelled one back; the old checks refuse while a donor of the cash form, a donor without any
-- contact or a message marked "no address" is kept.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "donor_imports")
     OR EXISTS (SELECT 1 FROM "donors"
                 WHERE "import_batch" IS NOT NULL OR "placed_at" IS NOT NULL
                    OR "cancelled_at" IS NOT NULL OR "approved_by_name" IS NOT NULL
                    OR "mobile_unreadable" OR "email_unreadable" OR "shares_proposed") THEN
    RAISE EXCEPTION 'qurbani_donors down: donors were imported, placed or cancelled; keep this migration';
  END IF;
END $$;

DROP INDEX "donor_messages_donor_id_animal_id_kind_channel_key";
ALTER TABLE "donor_messages" DROP CONSTRAINT "donor_messages_status_check";
ALTER TABLE "donor_messages" ADD CONSTRAINT "donor_messages_status_check"
  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'dry_run', 'suppressed'));

DROP INDEX "donors_import_batch_idx";
ALTER TABLE "donors" DROP CONSTRAINT "donors_import_batch_fkey";
DROP TABLE "donor_imports";

DROP INDEX "donors_project_id_transaction_id_key";
CREATE UNIQUE INDEX "donors_project_id_transaction_id_key" ON "donors"("project_id", "transaction_id")
  WHERE (transaction_id IS NOT NULL);
ALTER TABLE "donors" DROP CONSTRAINT "donors_cancel_check";
DROP INDEX "donors_cancelled_by_idx";
ALTER TABLE "donors" DROP CONSTRAINT "donors_cancelled_by_fkey";
ALTER TABLE "donors"
  DROP COLUMN "approved_by_name",
  DROP COLUMN "mobile_unreadable",
  DROP COLUMN "email_unreadable",
  DROP COLUMN "shares_proposed",
  DROP COLUMN "placed_at",
  DROP COLUMN "cancelled_at",
  DROP COLUMN "cancelled_by",
  DROP COLUMN "cancel_reason";

ALTER TABLE "donors" ADD CONSTRAINT "donors_contact_check" CHECK (mobile IS NOT NULL OR email IS NOT NULL);

ALTER TABLE "donors" DROP CONSTRAINT "donors_source_check";
UPDATE "donors" SET "source" = 'ssl' WHERE "source" = 'ssl_sheet';
ALTER TABLE "donors" ADD CONSTRAINT "donors_source_check" CHECK ("source" IN ('ssl', 'manual'));
