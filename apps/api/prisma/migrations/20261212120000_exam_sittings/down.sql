-- Reverses 20261212120000_exam_sittings (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The results stay; only their client ids
-- go with the column.
DROP INDEX IF EXISTS "exam_results_client_uuid_key";
ALTER TABLE "exam_results" DROP COLUMN IF EXISTS "client_uuid";
DROP INDEX IF EXISTS "exams_project_id_type_held_on_conducted_by_key";
