-- Reverses 20261230100000_donor_photo_note (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- A written comment would be lost, so this refuses while any donor holds one.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "donors" WHERE "photo_note" IS NOT NULL) THEN
    RAISE EXCEPTION 'donor_photo_note down: donors hold photo comments; keep this migration';
  END IF;
END $$;
ALTER TABLE "donors" DROP CONSTRAINT "donors_photo_note_check";
DROP INDEX "donors_photo_note_by_idx";
ALTER TABLE "donors" DROP CONSTRAINT "donors_photo_note_by_fkey";
ALTER TABLE "donors"
  DROP COLUMN "photo_note_at",
  DROP COLUMN "photo_note_by",
  DROP COLUMN "photo_note";
