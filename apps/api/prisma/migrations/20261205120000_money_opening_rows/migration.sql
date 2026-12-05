-- Data only: the opening rows of the budget ledger (docs/database/DATABASE_SCHEMA.md,
-- "budget_ledger"): what the projects and applications that came before the ledger's writers
-- hold. A project with a planned budget gets its Allocated. An application that holds its approval
-- (approved, in implementation or completed, closed after its package was handed over, or
-- delivered with a Spent row) gets its Approved: the amount spent on it once delivered, its
-- project's cost before that. A cancelled project, a project without a planned budget and a row
-- the ledger already holds get none. Every row refers to 'opening'.
INSERT INTO "budget_ledger" ("id", "project_id", "bucket", "amount", "reference_type", "reference_id")
SELECT gen_random_uuid(), p."id", 'allocated', p."cost_per_beneficiary" * p."target_beneficiaries",
       'opening', p."id"
  FROM "projects" p
 WHERE p."status" <> 'cancelled'
   AND p."cost_per_beneficiary" * p."target_beneficiaries" > 0
   AND NOT EXISTS (SELECT 1 FROM "budget_ledger" l
                    WHERE l."project_id" = p."id" AND l."bucket" = 'allocated');

INSERT INTO "budget_ledger" ("id", "project_id", "application_id", "bucket", "amount",
                             "reference_type", "reference_id")
SELECT gen_random_uuid(), a."project_id", a."id", 'approved', v."amount", 'opening', a."project_id"
  FROM "applications" a
  JOIN "projects" p ON p."id" = a."project_id"
 CROSS JOIN LATERAL (SELECT sum(s."amount") AS "spent" FROM "budget_ledger" s
                      WHERE s."application_id" = a."id" AND s."bucket" = 'spent') d
 CROSS JOIN LATERAL (SELECT coalesce(d."spent", p."cost_per_beneficiary") AS "amount") v
 WHERE v."amount" > 0
   AND (d."spent" IS NOT NULL
        OR a."status" IN ('approved', 'implementation', 'completed')
        OR (a."status" = 'closed' AND a."outcome" IN ('distributed', 'partial')))
   AND NOT EXISTS (SELECT 1 FROM "budget_ledger" l
                    WHERE l."application_id" = a."id" AND l."bucket" = 'approved');
