-- The exams of the dawah classes (docs/BUSINESS_RULES.md, the exams of self-reliance): one sitting
-- is one `exams` row per project, type, day and the দায়ী who held it, found or created when a result
-- is entered, so two results entered at once for the same sitting meet the same row. Each result
-- keeps the client id it was sent with, so a resent result answers the one already kept.
CREATE UNIQUE INDEX "exams_project_id_type_held_on_conducted_by_key"
  ON "exams"("project_id", "type", "held_on", "conducted_by");
ALTER TABLE "exam_results" ADD COLUMN "client_uuid" UUID;
CREATE UNIQUE INDEX "exam_results_client_uuid_key" ON "exam_results"("client_uuid");
