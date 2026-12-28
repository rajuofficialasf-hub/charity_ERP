-- The export jobs of a Qurbani session's donor list join the lists a person exports.
ALTER TABLE "export_jobs" DROP CONSTRAINT "export_jobs_kind_check";
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_kind_check"
  CHECK ("kind" IN ('volunteers', 'beneficiaries', 'applications', 'budgets', 'expense_claims', 'payments', 'vouchers', 'donors', 'beneficiary_profile', 'application'));
