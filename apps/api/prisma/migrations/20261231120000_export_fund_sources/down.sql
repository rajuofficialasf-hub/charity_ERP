-- Reverses 20261231120000_export_fund_sources (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the export jobs hold the lists and records they held before. The check refuses while an export
-- job of the money by fund source is kept; such a job is never deleted here.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'budgets', 'expense_claims', 'payments', 'vouchers', 'donors', 'beneficiary_profile', 'application'));
