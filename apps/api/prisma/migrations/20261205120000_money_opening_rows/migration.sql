-- Data only: the opening rows of the budget ledger (docs/database/DATABASE_SCHEMA.md, "budget_ledger"): what
-- the projects and applications that came before the ledger's writers hold. A project with a
-- planned budget gets its Allocated, and an application that holds its approval (approved, in
-- implementation or completed, or delivered with a Spent row) gets its Approved at its project's
-- cost. A cancelled project, a project without a planned budget and a row the ledger already holds
-- get none. Every row refers to 'opening', so the down removes exactly these rows.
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
SELECT gen_random_uuid(), a."project_id", a."id", 'approved', p."cost_per_beneficiary",
       'opening', a."project_id"
  FROM "applications" a
  JOIN "projects" p ON p."id" = a."project_id"
 WHERE p."cost_per_beneficiary" > 0
   AND (a."status" IN ('approved', 'implementation', 'completed')
        OR EXISTS (SELECT 1 FROM "budget_ledger" s
                    WHERE s."application_id" = a."id" AND s."bucket" = 'spent'))
   AND NOT EXISTS (SELECT 1 FROM "budget_ledger" l
                    WHERE l."application_id" = a."id" AND l."bucket" = 'approved');
