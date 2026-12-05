-- A distribution row keeps how many of its own photos the phone sends with it, so its application
-- completes only once none of them waits on the phone; and a distributed application posts its
-- cost to the budget's spent bucket once (docs/database/DATABASE_SCHEMA.md, "distributions" and
-- "budget_ledger").
ALTER TABLE "distributions" ADD COLUMN "photo_count" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_photo_count_check" CHECK ("photo_count" BETWEEN 0 AND 10);
CREATE UNIQUE INDEX "budget_ledger_distribution_spent_key" ON "budget_ledger"("application_id")
  WHERE "bucket" = 'spent' AND "reference_type" = 'activity';
