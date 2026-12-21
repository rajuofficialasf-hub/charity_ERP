-- The money of an advance that came back (docs/database/DATABASE_SCHEMA.md, "payments"): each
-- amount is a payment of the type advance_return on its application. A wrong record is cancelled,
-- never deleted: it keeps who cancelled it, when and why, and no longer counts.
ALTER TABLE "payments" DROP CONSTRAINT "payments_type_check";
ALTER TABLE "payments" ADD CONSTRAINT "payments_type_check"
  CHECK ("type" IN ('beneficiary_support', 'advance', 'volunteer_reimbursement', 'advance_return'));

ALTER TABLE "payments"
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_by" UUID,
  ADD COLUMN "cancel_reason" TEXT;
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "payments_cancelled_by_idx" ON "payments"("cancelled_by");
-- only a record of returned money is cancelled, by somebody and with a reason
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancel_check"
  CHECK (CASE WHEN "cancelled_at" IS NULL THEN "cancelled_by" IS NULL AND "cancel_reason" IS NULL
              ELSE "type" = 'advance_return' AND "cancelled_by" IS NOT NULL
                   AND "cancel_reason" IS NOT NULL AND btrim("cancel_reason") <> ''
         END);

-- a cancelled record gives its transaction id back, so the record that corrects it carries the
-- same one; among the records that count an id is still used once
DROP INDEX "payments_transaction_id_key";
CREATE UNIQUE INDEX "payments_transaction_id_key" ON "payments"("transaction_id") WHERE (cancelled_at IS NULL);
