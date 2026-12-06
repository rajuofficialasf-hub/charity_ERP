-- Reverses 20261205120000_money_opening_rows (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- removes the rows that migration wrote, and any reversal of them, which refers to 'opening' as
-- well. The ledger's writers may have measured later rows against an opening row, so each opening
-- row still standing is first written again under the writers' own reference (the project for
-- Allocated, the application for Approved), and every account reads as before. The ledger is
-- append-only, so its trigger is off inside this one transaction only, and a failure leaves it on.
-- The reversals go first, since they name the rows they cancel.
BEGIN;
INSERT INTO "budget_ledger" ("id", "project_id", "application_id", "fund_source_id", "bucket",
                             "amount", "reference_type", "reference_id")
SELECT gen_random_uuid(), o."project_id", o."application_id", o."fund_source_id", o."bucket",
       o."amount", CASE WHEN o."application_id" IS NULL THEN 'project' ELSE 'application' END,
       coalesce(o."application_id", o."project_id")
  FROM "budget_ledger" o
 WHERE o."reference_type" = 'opening' AND o."reverses_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "budget_ledger" r WHERE r."reverses_id" = o."id");
ALTER TABLE "budget_ledger" DISABLE TRIGGER "budget_ledger_append_only";
DELETE FROM "budget_ledger" WHERE "reference_type" = 'opening' AND "reverses_id" IS NOT NULL;
DELETE FROM "budget_ledger" WHERE "reference_type" = 'opening';
ALTER TABLE "budget_ledger" ENABLE TRIGGER "budget_ledger_append_only";
COMMIT;
