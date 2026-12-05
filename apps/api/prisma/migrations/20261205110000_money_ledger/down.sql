-- Reverses 20261205110000_money_ledger (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- The checks of the first migration come back as they were; rows written in the new shapes (a
-- draft or returned claim, a cash payment without an id, a reversing or opening ledger row) must be
-- gone before this runs, or the restored checks refuse them.
ALTER TABLE "payments" DROP COLUMN IF EXISTS "reconciled_at";
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_transaction_id_check";
ALTER TABLE "payments" ALTER COLUMN "transaction_id" SET NOT NULL;

ALTER TABLE "expense_items" DROP CONSTRAINT IF EXISTS "expense_items_verified_reason_check";
ALTER TABLE "expense_items" DROP CONSTRAINT IF EXISTS "expense_items_verified_amount_check";
ALTER TABLE "expense_items" DROP COLUMN IF EXISTS "verified_reason";
ALTER TABLE "expense_items" DROP COLUMN IF EXISTS "verified_amount";

ALTER TABLE "expense_claims" DROP CONSTRAINT IF EXISTS "expense_claims_verified_total_check";
DROP INDEX IF EXISTS "expense_claims_decided_by_idx";
ALTER TABLE "expense_claims" DROP CONSTRAINT IF EXISTS "expense_claims_decided_by_fkey";
ALTER TABLE "expense_claims" DROP COLUMN IF EXISTS "verified_total";
ALTER TABLE "expense_claims" DROP COLUMN IF EXISTS "decided_at";
ALTER TABLE "expense_claims" DROP COLUMN IF EXISTS "decided_by";
ALTER TABLE "expense_claims" DROP COLUMN IF EXISTS "rejected_reason";
ALTER TABLE "expense_claims" DROP COLUMN IF EXISTS "returned_reason";
ALTER TABLE "expense_claims" ALTER COLUMN "submitted_at" SET DEFAULT now();
ALTER TABLE "expense_claims" ALTER COLUMN "submitted_at" SET NOT NULL;
ALTER TABLE "expense_claims" ALTER COLUMN "status" SET DEFAULT 'submitted';
ALTER TABLE "expense_claims" DROP CONSTRAINT IF EXISTS "expense_claims_status_check";
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_status_check"
  CHECK ("status" IN ('submitted', 'verified', 'paid', 'rejected'));

ALTER TABLE "budget_ledger" DROP CONSTRAINT IF EXISTS "budget_ledger_reference_type_check";
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_reference_type_check"
  CHECK (reference_type IN ('payment', 'voucher', 'activity', 'project', 'expense_claim'));
ALTER TABLE "budget_ledger" DROP CONSTRAINT IF EXISTS "budget_ledger_amount_check";
DROP TRIGGER IF EXISTS budget_ledger_reversal_check ON "budget_ledger";
DROP FUNCTION IF EXISTS budget_ledger_check_reversal();
DROP INDEX IF EXISTS "budget_ledger_reverses_id_key";
ALTER TABLE "budget_ledger" DROP CONSTRAINT IF EXISTS "budget_ledger_reverses_id_fkey";
ALTER TABLE "budget_ledger" DROP COLUMN IF EXISTS "note";
ALTER TABLE "budget_ledger" DROP COLUMN IF EXISTS "reverses_id";
