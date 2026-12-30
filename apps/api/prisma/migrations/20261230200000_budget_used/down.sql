-- Reverses 20261230200000_budget_used (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the view of the first migration again, with remaining as the allocation less the money spent.
-- It holds no data of its own, so nothing is lost.
DROP VIEW project_budget_summary;

CREATE VIEW project_budget_summary AS
SELECT project_id, allocated, approved, spent, beneficiary_support, advance, actual_expense,
       voucher_submitted, voucher_verified, returned, expense_claimed, expense_paid,
       allocated - spent AS remaining,
       allocated - approved AS remaining_after_approved
FROM (
  SELECT project_id,
    coalesce(sum(amount) FILTER (WHERE bucket = 'allocated'), 0) AS allocated,
    coalesce(sum(amount) FILTER (WHERE bucket = 'approved'), 0) AS approved,
    coalesce(sum(amount) FILTER (WHERE bucket = 'spent'), 0) AS spent,
    coalesce(sum(amount) FILTER (WHERE bucket = 'beneficiary_support'), 0) AS beneficiary_support,
    coalesce(sum(amount) FILTER (WHERE bucket = 'advance'), 0) AS advance,
    coalesce(sum(amount) FILTER (WHERE bucket = 'actual_expense'), 0) AS actual_expense,
    coalesce(sum(amount) FILTER (WHERE bucket = 'voucher_submitted'), 0) AS voucher_submitted,
    coalesce(sum(amount) FILTER (WHERE bucket = 'voucher_verified'), 0) AS voucher_verified,
    coalesce(sum(amount) FILTER (WHERE bucket = 'returned'), 0) AS returned,
    coalesce(sum(amount) FILTER (WHERE bucket = 'expense_claimed'), 0) AS expense_claimed,
    coalesce(sum(amount) FILTER (WHERE bucket = 'expense_paid'), 0) AS expense_paid
  FROM budget_ledger
  GROUP BY project_id
) buckets;

-- the reporting role reads this view (prisma/sql/roles.sql); a view made again loses its grant
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_readonly') THEN
    GRANT SELECT ON project_budget_summary TO css_readonly;
  END IF;
END $$;
