-- Reverses 20261229100000_export_donor_list (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the export jobs hold the lists and records they held before. The check refuses while a donor
-- list's export job is kept; such a job is never deleted here.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'budgets', 'expense_claims', 'payments', 'vouchers', 'beneficiary_profile', 'application'));
