-- Reverses 20261216150000_construction_progress (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The older schema cannot say that an
-- update was taken back: the columns go, and the audit log keeps every step with its reason.
ALTER TABLE "activities" DROP CONSTRAINT IF EXISTS "activities_withdrawn_check";
ALTER TABLE "activities" DROP CONSTRAINT IF EXISTS "activities_photos_expected_check";
DROP INDEX IF EXISTS "activities_withdrawn_by_idx";
ALTER TABLE "activities" DROP CONSTRAINT IF EXISTS "activities_withdrawn_by_fkey";
ALTER TABLE "activities" DROP COLUMN IF EXISTS "withdrawn_reason";
ALTER TABLE "activities" DROP COLUMN IF EXISTS "withdrawn_by";
ALTER TABLE "activities" DROP COLUMN IF EXISTS "withdrawn_at";
ALTER TABLE "activities" DROP COLUMN IF EXISTS "photos_expected";
