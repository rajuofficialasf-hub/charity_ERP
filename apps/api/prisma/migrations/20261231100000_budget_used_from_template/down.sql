-- Reverses 20261231100000_budget_used_from_template (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the view chooses the used bucket by the workflow's key again, and the definitions stored before
-- the template field existed lose the field the migration gave them. The template versions that
-- carry the field themselves (advance_voucher 7, implementation_evidence 6 and later) keep it, as
-- their files do. The view holds no data of its own, so nothing is lost.
UPDATE workflow_definitions
   SET definition = definition - 'money'
 WHERE (key = 'advance_voucher' AND version < 7)
    OR (key = 'implementation_evidence' AND version < 6);

DROP VIEW project_budget_summary;

CREATE VIEW project_budget_summary AS
SELECT b.project_id, b.allocated, b.approved, b.spent, b.beneficiary_support, b.advance,
       b.actual_expense, b.voucher_submitted, b.voucher_verified, b.returned, b.expense_claimed,
       b.expense_paid,
       u.used,
       b.allocated - u.used AS remaining,
       b.allocated - b.approved AS remaining_after_approved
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
) b
JOIN projects p ON p.id = b.project_id
JOIN workflow_definitions w ON w.id = p.workflow_definition_id
CROSS JOIN LATERAL (
  SELECT CASE WHEN w.key IN ('advance_voucher', 'implementation_evidence')
              THEN b.actual_expense ELSE b.spent END AS used
) u;

-- the reporting role reads this view (prisma/sql/roles.sql); a view made again loses its grant
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_readonly') THEN
    GRANT SELECT ON project_budget_summary TO css_readonly;
  END IF;
END $$;
