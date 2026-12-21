-- Reverses 20261221180000_payment_returns (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- a payment is a claim's, a beneficiary's support or an advance again. The check refuses while a
-- record of returned money is kept; such a record is never deleted here, so nothing of a cancel
-- is lost either. With no such record left no payment is cancelled, so every transaction id is
-- used once again without the condition.
ALTER TABLE "payments" DROP CONSTRAINT "payments_type_check";
ALTER TABLE "payments" ADD CONSTRAINT "payments_type_check"
  CHECK ("type" IN ('beneficiary_support', 'advance', 'volunteer_reimbursement'));
DROP INDEX "payments_transaction_id_key";
CREATE UNIQUE INDEX "payments_transaction_id_key" ON "payments"("transaction_id");
ALTER TABLE "payments" DROP CONSTRAINT "payments_cancel_check";
DROP INDEX "payments_cancelled_by_idx";
ALTER TABLE "payments" DROP CONSTRAINT "payments_cancelled_by_fkey";
ALTER TABLE "payments"
  DROP COLUMN "cancelled_at",
  DROP COLUMN "cancelled_by",
  DROP COLUMN "cancel_reason";
