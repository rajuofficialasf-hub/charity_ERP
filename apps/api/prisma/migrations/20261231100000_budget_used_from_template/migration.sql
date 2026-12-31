-- Data only: the schema does not change; the view keeps its columns and reads its used bucket anew.
-- The money a project has used of its budget is named by its workflow's template (`money.used`)
-- and no longer by the workflow's key, so a new template chooses it without a change of code. The
-- code (packages/shared/src/projects/account.ts `usedBucketOf`) and this view both read it from the
-- definition row the project was made from.
--
-- The definitions stored before the field existed get it with the value the key gave them: the
-- actual expense on safe water (advance_voucher, up to version 6) and on self-reliance
-- (implementation_evidence, up to version 5); every other workflow keeps the money spent, which a
-- template that names nothing means. A project's used figure is therefore the same before and
-- after this migration.
UPDATE workflow_definitions
   SET definition = definition || '{"money": {"used": "actual_expense"}}'::jsonb
 WHERE key IN ('advance_voucher', 'implementation_evidence')
   AND NOT (definition ? 'money');

-- The view keeps its columns; only the choice of the used bucket changes.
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
  SELECT CASE WHEN w.definition->'money'->>'used' = 'actual_expense'
              THEN b.actual_expense ELSE b.spent END AS used
) u;

-- the reporting role reads this view (prisma/sql/roles.sql); a view made again loses its grant
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'css_readonly') THEN
    GRANT SELECT ON project_budget_summary TO css_readonly;
  END IF;
END $$;
