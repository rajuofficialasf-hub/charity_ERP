-- The export jobs of the money by fund source join the Finance Team's money lists.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'budgets', 'expense_claims', 'payments', 'vouchers', 'fund_sources', 'donors', 'beneficiary_profile', 'application'));
