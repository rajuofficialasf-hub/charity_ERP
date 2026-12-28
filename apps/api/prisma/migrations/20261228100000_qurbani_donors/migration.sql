-- Qurbani donors as the office imports and keeps them (docs/database/DATABASE_SCHEMA.md, "donors",
-- "donor_imports"). The Qurbani tables hold no rows yet, so the checks are replaced in place.

-- the two sheets and the hand entry
ALTER TABLE "donors" DROP CONSTRAINT "donors_source_check";
UPDATE "donors" SET "source" = 'ssl_sheet' WHERE "source" = 'ssl';
ALTER TABLE "donors" ADD CONSTRAINT "donors_source_check"
  CHECK ("source" IN ('ssl_sheet', 'cash_form', 'manual'));

-- a donor with no usable contact keeps their shares; their messages read "no address"
ALTER TABLE "donors" DROP CONSTRAINT "donors_contact_check";

ALTER TABLE "donors"
  ADD COLUMN "approved_by_name" TEXT,
  ADD COLUMN "mobile_unreadable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "email_unreadable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "shares_proposed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "placed_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_by" UUID,
  ADD COLUMN "cancel_reason" TEXT;
ALTER TABLE "donors" ADD CONSTRAINT "donors_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "donors_cancelled_by_idx" ON "donors"("cancelled_by");
-- a cancel names who cancelled and why
ALTER TABLE "donors" ADD CONSTRAINT "donors_cancel_check"
  CHECK (CASE WHEN "cancelled_at" IS NULL THEN "cancelled_by" IS NULL AND "cancel_reason" IS NULL
              ELSE "cancelled_by" IS NOT NULL AND "cancel_reason" IS NOT NULL
                   AND btrim("cancel_reason") <> ''
         END);
-- a cancelled donor gives up their transaction id, so a wrong count is fixed by entering the donor
-- again under the same id
DROP INDEX "donors_project_id_transaction_id_key";
CREATE UNIQUE INDEX "donors_project_id_transaction_id_key" ON "donors"("project_id", "transaction_id")
  WHERE "transaction_id" IS NOT NULL AND "cancelled_at" IS NULL;

-- one import of a sheet: its rows wait here, parsed, until the official confirms; the file itself
-- is never kept, and the rows are cleared at the confirm or when the preview expires
CREATE TABLE "donor_imports" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'preview',
    "rows" JSONB,
    "column_choice" JSONB NOT NULL DEFAULT '{}',
    "report" JSONB NOT NULL DEFAULT '{}',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "confirmed_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "donor_imports_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_kind_check" CHECK ("kind" IN ('ssl_sheet', 'cash_form'));
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_state_check" CHECK ("state" IN ('preview', 'confirmed', 'expired'));
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_sha256_check" CHECK ("file_sha256" ~ '^[0-9a-f]{64}$');
-- the parsed rows exist only while the preview waits
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_rows_check"
  CHECK (("state" = 'preview') = ("rows" IS NOT NULL));
ALTER TABLE "donor_imports" ADD CONSTRAINT "donor_imports_confirmed_check"
  CHECK (("state" = 'confirmed') = ("confirmed_at" IS NOT NULL AND "confirmed_by" IS NOT NULL));
CREATE INDEX "donor_imports_project_id_created_at_idx" ON "donor_imports"("project_id", "created_at");
CREATE INDEX "donor_imports_expires_at_idx" ON "donor_imports"("expires_at") WHERE ("state" = 'preview');
CREATE INDEX "donor_imports_confirmed_by_idx" ON "donor_imports"("confirmed_by");
CREATE INDEX "donor_imports_created_by_idx" ON "donor_imports"("created_by");
CREATE INDEX "donor_imports_updated_by_idx" ON "donor_imports"("updated_by");
CREATE TRIGGER donor_imports_set_updated_at BEFORE UPDATE ON "donor_imports"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- a donor brought in by an import points at it
ALTER TABLE "donors" ADD CONSTRAINT "donors_import_batch_fkey" FOREIGN KEY ("import_batch") REFERENCES "donor_imports"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "donors_import_batch_idx" ON "donors"("import_batch");

-- a donor without an address is marked, not sent; a pre-notification sent again after a change of
-- volunteer updates its own row, so a donor has one row per animal, kind and channel
ALTER TABLE "donor_messages" DROP CONSTRAINT "donor_messages_status_check";
ALTER TABLE "donor_messages" ADD CONSTRAINT "donor_messages_status_check"
  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'dry_run', 'suppressed', 'no_address'));
CREATE UNIQUE INDEX "donor_messages_donor_id_animal_id_kind_channel_key"
  ON "donor_messages"("donor_id", "animal_id", "kind", "channel");
