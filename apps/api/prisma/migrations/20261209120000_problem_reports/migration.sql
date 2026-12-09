-- The problems people report from the app during the pilot (docs/BUSINESS_RULES.md, "Problem
-- reports"): the person's own description, the page and app they were on, and how the central team
-- or the RPM handled it. A report is never removed; it moves new -> in progress -> resolved, and a
-- resolved one carries who resolved it, when and the comment. A report's one photo is a file of a
-- kind of its own, linked to the report through file_links.
CREATE TABLE "problem_reports" (
    "id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "page_path" TEXT,
    "app_version" TEXT,
    "user_agent" TEXT,
    "language" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "resolution_comment" TEXT,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_by" UUID,

    CONSTRAINT "problem_reports_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_status_check"
  CHECK ("status" IN ('new', 'in_progress', 'resolved'));
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_description_check"
  CHECK (char_length("description") BETWEEN 1 AND 2000);
-- the page without its query or fragment, so no search term or id of a person is kept, and never
-- a second leading slash, a backslash or a control character, so it never points elsewhere
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_page_path_check"
  CHECK ("page_path" IS NULL OR (
    "page_path" ~ '^/([A-Za-z0-9._~%!$&''()*+,;=:@-][A-Za-z0-9._~%!$&''()*+,;=:@/-]*)?$'
    AND char_length("page_path") <= 200));
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_app_version_check"
  CHECK ("app_version" IS NULL OR "app_version" ~ '^[0-9A-Za-z.+-]{1,40}$');
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_user_agent_check"
  CHECK ("user_agent" IS NULL OR char_length("user_agent") <= 300);
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_language_check"
  CHECK ("language" IN ('bn', 'en'));
-- a resolved report says who resolved it, when and how; an open one says none of it
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_resolution_check"
  CHECK (
    ("status" = 'resolved'
      AND "resolved_by" IS NOT NULL AND "resolved_at" IS NOT NULL
      AND "resolution_comment" IS NOT NULL
      AND char_length("resolution_comment") BETWEEN 1 AND 1000)
    OR ("status" <> 'resolved'
      AND "resolved_by" IS NULL AND "resolved_at" IS NULL AND "resolution_comment" IS NULL)
  );

ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_reporter_id_fkey"
  FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_resolved_by_fkey"
  FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_updated_by_fkey"
  FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX "problem_reports_reporter_id_idx" ON "problem_reports"("reporter_id");
CREATE INDEX "problem_reports_status_created_at_idx" ON "problem_reports"("status", "created_at");
CREATE INDEX "problem_reports_resolved_by_idx" ON "problem_reports"("resolved_by");
CREATE INDEX "problem_reports_created_by_idx" ON "problem_reports"("created_by");
CREATE INDEX "problem_reports_updated_by_idx" ON "problem_reports"("updated_by");
CREATE TRIGGER problem_reports_set_updated_at BEFORE UPDATE ON "problem_reports"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The report's photo: a file kind and a link target of its own
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo'));
ALTER TABLE "file_links" DROP CONSTRAINT "file_links_entity_type_check";
ALTER TABLE "file_links"
  ADD CONSTRAINT "file_links_entity_type_check"
  CHECK (entity_type IN ('application', 'activity', 'voucher', 'expense_claim', 'payment', 'document', 'animal', 'issue', 'media_subject', 'media_story', 'volunteer', 'beneficiary', 'followup_evaluation', 'user', 'public_submission', 'program', 'project_series', 'problem_report'));
