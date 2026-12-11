-- Reverses 20261212090000_volunteer_gender (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The volunteers' genders go with the column;
-- the audit log keeps each value the office set.
ALTER TABLE "volunteers" DROP CONSTRAINT IF EXISTS "volunteers_gender_list_gender_code_fkey";
ALTER TABLE "volunteers" DROP CONSTRAINT IF EXISTS "volunteers_gender_list_check";
ALTER TABLE "volunteers" DROP COLUMN IF EXISTS "gender_list";
ALTER TABLE "volunteers" DROP COLUMN IF EXISTS "gender_code";
