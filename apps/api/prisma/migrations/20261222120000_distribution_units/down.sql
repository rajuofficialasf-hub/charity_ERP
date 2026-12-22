-- Reverses 20261222120000_distribution_units (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the number of a day's row is dropped with its values; the stock movements of the rows still
-- hold each row's quantity.
ALTER TABLE "distributions" DROP CONSTRAINT "distributions_units_check";
ALTER TABLE "distributions" DROP COLUMN "units";
