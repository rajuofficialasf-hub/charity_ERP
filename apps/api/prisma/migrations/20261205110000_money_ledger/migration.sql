-- The money of a project (docs/database/DATABASE_SCHEMA.md, "budget_ledger", "expense_claims",
-- "expense_items" and "payments"; docs/DECISION_LOG.md, the money of a project). The ledger stays
-- append-only through the triggers of the first migration: a correction is a new row that names
-- the row it reverses, and a row is reversed once. An expense claim is drafted before it is sent so
-- its voucher photos can be uploaded against it, may be sent back for correction, and keeps what its
-- verifier allowed per item; a verifier lowers an amount with a reason and never raises it. A cash
-- payment has no transaction id; every other method needs one, stored in the form the API gives it
-- (no spaces, in capitals), so the unique index compares the same form.

ALTER TABLE "budget_ledger" ADD COLUMN "reverses_id" UUID;
ALTER TABLE "budget_ledger" ADD COLUMN "note" TEXT;
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_reverses_id_fkey"
  FOREIGN KEY ("reverses_id") REFERENCES "budget_ledger"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE UNIQUE INDEX "budget_ledger_reverses_id_key" ON "budget_ledger"("reverses_id");
-- a zero row written before this migration (a distribution on a project whose cost was 0) cannot
-- leave the append-only ledger, so the check holds for every new row and leaves those standing
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_amount_check" CHECK ("amount" <> 0) NOT VALID;
ALTER TABLE "budget_ledger" DROP CONSTRAINT "budget_ledger_reference_type_check";
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_reference_type_check"
  CHECK (reference_type IN ('payment', 'voucher', 'activity', 'project', 'expense_claim', 'application', 'opening'));

-- A reversing row cancels exactly the row it names: the same project, application, fund, bucket
-- and reference, the amount negated, and never a reversing row itself.
CREATE FUNCTION budget_ledger_check_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original budget_ledger%ROWTYPE;
BEGIN
  SELECT * INTO original FROM budget_ledger WHERE id = NEW.reverses_id;
  IF original.reverses_id IS NOT NULL
     OR original.project_id <> NEW.project_id
     OR original.application_id IS DISTINCT FROM NEW.application_id
     OR original.fund_source_id IS DISTINCT FROM NEW.fund_source_id
     OR original.bucket <> NEW.bucket
     OR original.reference_type <> NEW.reference_type
     OR original.reference_id <> NEW.reference_id
     OR original.amount <> -NEW.amount THEN
    RAISE EXCEPTION 'budget_ledger_reversal_check: a reversing ledger row must cancel the row it names'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'budget_ledger_reversal_check';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER budget_ledger_reversal_check BEFORE INSERT ON "budget_ledger"
  FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION budget_ledger_check_reversal();

ALTER TABLE "expense_claims" DROP CONSTRAINT "expense_claims_status_check";
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_status_check"
  CHECK ("status" IN ('draft', 'submitted', 'returned', 'verified', 'paid', 'rejected'));
ALTER TABLE "expense_claims" ALTER COLUMN "status" SET DEFAULT 'draft';
ALTER TABLE "expense_claims" ALTER COLUMN "submitted_at" DROP NOT NULL;
ALTER TABLE "expense_claims" ALTER COLUMN "submitted_at" DROP DEFAULT;
ALTER TABLE "expense_claims" ADD COLUMN "returned_reason" TEXT;
ALTER TABLE "expense_claims" ADD COLUMN "rejected_reason" TEXT;
ALTER TABLE "expense_claims" ADD COLUMN "decided_by" UUID;
ALTER TABLE "expense_claims" ADD COLUMN "decided_at" TIMESTAMPTZ(6);
ALTER TABLE "expense_claims" ADD COLUMN "verified_total" DECIMAL(14,2);
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_decided_by_fkey"
  FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "expense_claims_decided_by_idx" ON "expense_claims"("decided_by");
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_verified_total_check"
  CHECK ("verified_total" IS NULL OR "verified_total" >= 0);

ALTER TABLE "expense_items" ADD COLUMN "verified_amount" DECIMAL(14,2);
ALTER TABLE "expense_items" ADD COLUMN "verified_reason" TEXT;
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_verified_amount_check"
  CHECK ("verified_amount" IS NULL OR ("verified_amount" >= 0 AND "verified_amount" <= "amount"));
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_verified_reason_check"
  CHECK ("verified_amount" IS NULL OR "verified_amount" = "amount" OR "verified_reason" IS NOT NULL);

ALTER TABLE "payments" ALTER COLUMN "transaction_id" DROP NOT NULL;
ALTER TABLE "payments" ADD CONSTRAINT "payments_transaction_id_check"
  CHECK (CASE WHEN "transaction_id" IS NULL THEN "method_code" = 'cash'
              ELSE "transaction_id" <> '' AND "transaction_id" = upper(regexp_replace("transaction_id", '\s', '', 'g'))
         END);
ALTER TABLE "payments" ADD COLUMN "reconciled_at" TIMESTAMPTZ(6);
