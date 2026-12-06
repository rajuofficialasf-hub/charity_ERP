-- The export jobs of the Finance Team's four money lists: each project's budget, the volunteers'
-- expense claims, the payments and the vouchers join the lists a person exports.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'budgets', 'expense_claims', 'payments', 'vouchers', 'beneficiary_profile', 'application'));
