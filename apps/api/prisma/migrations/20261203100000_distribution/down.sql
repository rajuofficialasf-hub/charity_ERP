-- Reverses 20261203100000_distribution (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The dispatches, the remaining figures,
-- the courier addresses, the group photo links and the death or relocation reports go with their
-- tables and columns; the stock movements and the audit log keep every count and change. The
-- stock account reads the remaining figure from the movements again.
CREATE OR REPLACE VIEW stock_balances AS
SELECT project_id, volunteer_id, item, sent, received, distributed, remaining, damaged, returned,
       (sent = distributed + remaining + damaged) AS balanced
FROM (
  SELECT project_id, volunteer_id, item,
    coalesce(sum(quantity) FILTER (WHERE kind = 'sent'), 0) AS sent,
    coalesce(sum(quantity) FILTER (WHERE kind = 'received'), 0) AS received,
    coalesce(sum(quantity) FILTER (WHERE kind = 'distributed'), 0) AS distributed,
    coalesce(sum(quantity) FILTER (WHERE kind = 'remaining'), 0) AS remaining,
    coalesce(sum(quantity) FILTER (WHERE kind = 'damaged'), 0) AS damaged,
    coalesce(sum(quantity) FILTER (WHERE kind = 'returned'), 0) AS returned
  FROM stock_movements
  GROUP BY project_id, volunteer_id, item
) totals;

ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "stock_movements_kind_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_kind_check" CHECK ("kind" IN ('sent', 'received', 'distributed', 'remaining', 'damaged', 'returned'));

DROP INDEX IF EXISTS "activities_distribution_group_key";

ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_report_check";
ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_report_state_check";
ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_reported_status_check";
ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_group_activity_id_fkey";
ALTER TABLE "distributions" DROP CONSTRAINT IF EXISTS "distributions_decided_by_fkey";
DROP INDEX IF EXISTS "distributions_group_activity_id_idx";
DROP INDEX IF EXISTS "distributions_decided_by_idx";
DROP INDEX IF EXISTS "distributions_report_state_idx";
ALTER TABLE "distributions"
  DROP COLUMN IF EXISTS "group_activity_id",
  DROP COLUMN IF EXISTS "reported_status",
  DROP COLUMN IF EXISTS "report_state",
  DROP COLUMN IF EXISTS "decided_by",
  DROP COLUMN IF EXISTS "decided_at",
  DROP COLUMN IF EXISTS "decision_reason";

ALTER TABLE "volunteers" DROP CONSTRAINT IF EXISTS "volunteers_courier_address_check";
ALTER TABLE "volunteers" DROP COLUMN IF EXISTS "courier_address";

DROP TABLE IF EXISTS "stock_remainders";
DROP TABLE IF EXISTS "stock_dispatches";
