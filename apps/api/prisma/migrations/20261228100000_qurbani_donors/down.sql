-- Reverses 20261228100000_qurbani_donors (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- Nothing of a donor is deleted here: the old checks refuse while a donor of the cash form, a donor
-- without any contact or a message marked "no address" is kept. A donor keeps its import_batch id
-- as a plain value once the imports' table is gone.
DROP INDEX "donor_messages_donor_id_animal_id_kind_channel_key";
ALTER TABLE "donor_messages" DROP CONSTRAINT "donor_messages_status_check";
ALTER TABLE "donor_messages" ADD CONSTRAINT "donor_messages_status_check"
  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'dry_run', 'suppressed'));

DROP INDEX "donors_import_batch_idx";
ALTER TABLE "donors" DROP CONSTRAINT "donors_import_batch_fkey";
DROP TABLE "donor_imports";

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
