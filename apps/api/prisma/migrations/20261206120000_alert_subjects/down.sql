-- Reverses 20261206120000_alert_subjects (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- the thresholds lose the two figures, the recorded attempts go with their table, and an alert is
-- again one per kind and subject whatever its session. The earlier index refuses while two open
-- alerts share a kind and a subject across sessions; resolve them first, no alert is deleted here.
-- That index comes first, so a refusal stops the script before anything is removed, however the
-- script is run.
CREATE UNIQUE INDEX "alerts_kind_subject_type_subject_id_key"
  ON "alerts"("kind", "subject_type", "subject_id") WHERE (status <> 'resolved');
DROP INDEX IF EXISTS "alerts_kind_project_id_subject_type_subject_id_key";

UPDATE "settings"
   SET "value" = "value" - 'identityAttemptCount' - 'photoGraceHours'
 WHERE "key" = 'monitoring.thresholds';

DROP TABLE IF EXISTS "identity_attempts";

ALTER TABLE "alerts" DROP CONSTRAINT IF EXISTS "alerts_location_check";
ALTER TABLE "alerts" DROP CONSTRAINT IF EXISTS "alerts_subject_type_check";
DROP TRIGGER IF EXISTS alerts_set_updated_at ON "alerts";
ALTER TABLE "alerts"
  DROP COLUMN IF EXISTS "location_id",
  DROP COLUMN IF EXISTS "resolved_by",
  DROP COLUMN IF EXISTS "resolution_note",
  DROP COLUMN IF EXISTS "updated_at";
