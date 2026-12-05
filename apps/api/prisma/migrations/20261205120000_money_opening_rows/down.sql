-- Reverses 20261205120000_money_opening_rows (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- removes exactly the rows that migration wrote, and any reversal of them, which refers to
-- 'opening' as well. The ledger is append-only, so its trigger is off inside this one transaction
-- only, and a failure leaves it on. The reversals go first, since they name the rows they cancel.
BEGIN;
ALTER TABLE "budget_ledger" DISABLE TRIGGER "budget_ledger_append_only";
DELETE FROM "budget_ledger" WHERE "reference_type" = 'opening' AND "reverses_id" IS NOT NULL;
DELETE FROM "budget_ledger" WHERE "reference_type" = 'opening';
ALTER TABLE "budget_ledger" ENABLE TRIGGER "budget_ledger_append_only";
COMMIT;
