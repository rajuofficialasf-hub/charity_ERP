-- Reverses 20261205150000_export_finance_lists (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the export jobs hold the three person lists and the two records again. The check refuses while
-- a money list's export job is kept; such a job is never deleted here.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'beneficiary_profile', 'application'));
