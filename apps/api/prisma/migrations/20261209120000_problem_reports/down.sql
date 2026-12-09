-- Reverses 20261209120000_problem_reports (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The older schema has no place for a
-- problem report, so the reports go with their table and the links of their photos are removed (a
-- link is a pointer). The photos themselves stay rows of the files table, as evidence photos
-- without a link under the older kind list, which nobody but their uploader reads; rows of the
-- files table are never removed. Take a copy of the reports first if they are still needed.
DELETE FROM "file_links" WHERE entity_type = 'problem_report';
UPDATE "files" SET kind = 'evidence' WHERE kind = 'problem_report_photo';
ALTER TABLE "file_links" DROP CONSTRAINT "file_links_entity_type_check";
ALTER TABLE "file_links"
  ADD CONSTRAINT "file_links_entity_type_check"
  CHECK (entity_type IN ('application', 'activity', 'voucher', 'expense_claim', 'payment', 'document', 'animal', 'issue', 'media_subject', 'media_story', 'volunteer', 'beneficiary', 'followup_evaluation', 'user', 'public_submission', 'program', 'project_series'));
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo'));

DROP TABLE IF EXISTS "problem_reports";
