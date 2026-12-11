-- The photos an official takes on a field visit of an application: a file kind of their own,
-- linked to the visit's activity, read by the office only.
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo', 'visit_photo'));
