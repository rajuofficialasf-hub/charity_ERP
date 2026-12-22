-- Reverses 20261222090000_tree_planting_units (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the kind and the saplings of an application, the request for another visit, the saplings a
-- visit recommends and whether it decides the application are dropped with their values; the answers of the form still hold the kind and
-- the saplings asked.
ALTER TABLE "site_verifications" DROP CONSTRAINT "site_verifications_recommended_units_check";
ALTER TABLE "site_verifications" DROP COLUMN "direct_decision";
ALTER TABLE "site_verifications" DROP COLUMN "recommended_units";
ALTER TABLE "applications" DROP CONSTRAINT "applications_revisit_check";
ALTER TABLE "applications" DROP CONSTRAINT "applications_units_check";
DROP INDEX "applications_revisit_requested_by_idx";
ALTER TABLE "applications" DROP CONSTRAINT "applications_revisit_requested_by_fkey";
ALTER TABLE "applications"
  DROP COLUMN "kind_code",
  DROP COLUMN "requested_units",
  DROP COLUMN "approved_units",
  DROP COLUMN "revisit_requested_at",
  DROP COLUMN "revisit_requested_by",
  DROP COLUMN "revisit_comment";
