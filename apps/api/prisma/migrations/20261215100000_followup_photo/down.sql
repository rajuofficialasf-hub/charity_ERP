-- Reverses 20261215100000_followup_photo (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The older schema has no kind for a
-- follow-up's photo, so the links of those photos are removed (a link is a pointer) and the photos
-- stay rows of the files table as evidence photos without a link, which nobody but their uploader
-- reads; rows of the files table are never removed.
DELETE FROM "file_links"
 WHERE file_id IN (SELECT id FROM "files" WHERE kind = 'followup_photo');
UPDATE "files" SET kind = 'evidence' WHERE kind = 'followup_photo';
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo', 'visit_photo', 'placard_photo'));
