-- Reverses 20261203150000_distribution_photos (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
DROP INDEX IF EXISTS "budget_ledger_distribution_spent_key";
ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_photo_count_check";
ALTER TABLE "distributions" DROP COLUMN IF EXISTS "photo_count";
