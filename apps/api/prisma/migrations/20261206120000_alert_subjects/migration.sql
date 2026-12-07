-- The monitoring alerts of the project dashboard (docs/BUSINESS_RULES.md, "Monitoring, follow-up
-- and work summaries"): an alert is about a subject of one session, carries the area it lies in,
-- and records who closed it and why; the attempts on a known identity are kept so the daily scan
-- can count them; the thresholds gain the attempt count and the grace for missing photos.

-- 1. What an alert carries
ALTER TABLE "alerts"
  ADD COLUMN "location_id" UUID,
  ADD COLUMN "resolved_by" UUID,
  ADD COLUMN "resolution_note" TEXT,
  ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now();

-- An alert about a distribution row lies in the area of that row's application; the rows that
-- exist get it here, and each keeps the time it was raised as its last change
UPDATE "alerts" a
   SET "location_id" = app."region_location_id"
  FROM "activities" act
  JOIN "applications" app ON app."id" = act."application_id"
 WHERE a."subject_type" = 'activity' AND a."subject_id" = act."id";
UPDATE "alerts" SET "updated_at" = "raised_at";

ALTER TABLE "alerts" ADD CONSTRAINT "alerts_location_id_fkey"
  FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_resolved_by_fkey"
  FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "alerts_location_id_idx" ON "alerts"("location_id");
CREATE INDEX "alerts_resolved_by_idx" ON "alerts"("resolved_by");
CREATE TRIGGER alerts_set_updated_at BEFORE UPDATE ON "alerts"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. An alert that is not about the whole session never goes without its area, so a reader of
-- one area is never shown another area's alert
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_subject_type_check"
  CHECK ("subject_type" IN ('project', 'activity', 'area', 'volunteer'));
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_location_check"
  CHECK ("subject_type" IS NULL OR "subject_type" = 'project' OR "location_id" IS NOT NULL);

-- 3. One open alert of a kind per subject of a session: the same area or volunteer is a subject
-- in many sessions
DROP INDEX "alerts_kind_subject_type_subject_id_key";
CREATE UNIQUE INDEX "alerts_kind_project_id_subject_type_subject_id_key"
  ON "alerts"("kind", "project_id", "subject_type", "subject_id") WHERE (status <> 'resolved');

-- 4. The attempts on a known identity: a volunteer's application refused because the person
-- already has one in the session, or an offline entry held because its number is known. The row
-- names the profile, never an identity number, and is never changed or removed.
CREATE TABLE "identity_attempts" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "volunteer_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "client_uuid" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "identity_attempts_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "identity_attempts" ADD CONSTRAINT "identity_attempts_kind_check"
  CHECK ("kind" IN ('refused', 'held'));
ALTER TABLE "identity_attempts" ADD CONSTRAINT "identity_attempts_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "identity_attempts" ADD CONSTRAINT "identity_attempts_volunteer_id_fkey"
  FOREIGN KEY ("volunteer_id") REFERENCES "volunteers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "identity_attempts" ADD CONSTRAINT "identity_attempts_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "identity_attempts" ADD CONSTRAINT "identity_attempts_beneficiary_id_fkey"
  FOREIGN KEY ("beneficiary_id") REFERENCES "beneficiaries"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "identity_attempts_project_id_volunteer_id_created_at_idx"
  ON "identity_attempts"("project_id", "volunteer_id", "created_at");
CREATE INDEX "identity_attempts_volunteer_id_idx" ON "identity_attempts"("volunteer_id");
CREATE INDEX "identity_attempts_actor_user_id_idx" ON "identity_attempts"("actor_user_id");
CREATE INDEX "identity_attempts_beneficiary_id_idx" ON "identity_attempts"("beneficiary_id");
-- an entry sent again from the phone's queue is the same attempt
CREATE UNIQUE INDEX "identity_attempts_project_id_volunteer_id_client_uuid_key"
  ON "identity_attempts"("project_id", "volunteer_id", "client_uuid") WHERE (client_uuid IS NOT NULL);
CREATE TRIGGER identity_attempts_append_only BEFORE UPDATE OR DELETE ON "identity_attempts"
  FOR EACH ROW EXECUTE FUNCTION forbid_log_change();
CREATE TRIGGER identity_attempts_no_truncate BEFORE TRUNCATE ON "identity_attempts"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_log_change();

-- 5. The stored thresholds are read whole or not at all, so a row an admin edited gains the two
-- new figures with their starting values and keeps every figure it has
UPDATE "settings"
   SET "value" = "value" || jsonb_build_object('identityAttemptCount', 3)
 WHERE "key" = 'monitoring.thresholds' AND ("value" -> 'identityAttemptCount') IS NULL;
UPDATE "settings"
   SET "value" = "value" || jsonb_build_object('photoGraceHours', 24)
 WHERE "key" = 'monitoring.thresholds' AND ("value" -> 'photoGraceHours') IS NULL;
