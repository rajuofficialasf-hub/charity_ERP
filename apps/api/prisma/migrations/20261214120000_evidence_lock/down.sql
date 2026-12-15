-- Reverses 20261214120000_evidence_lock (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The triggers of the evidence lock are
-- dropped first, so the placard photos can be given the older schema's kind. The older schema has
-- no kind for a placard photo, so the links of those photos are removed (a link is a pointer) and
-- the photos stay rows of the files table as evidence photos without a link; rows of the files
-- table are never removed. A locked file keeps its locked_at, which the older schema has too.
DROP TRIGGER IF EXISTS files_locked ON "files";
DROP FUNCTION IF EXISTS forbid_locked_file_change();
DROP TRIGGER IF EXISTS file_links_locked ON "file_links";
DROP FUNCTION IF EXISTS forbid_locked_link_change();
DROP TRIGGER IF EXISTS file_links_locked_evidence ON "file_links";
DROP FUNCTION IF EXISTS forbid_link_to_locked_evidence();
DROP TRIGGER IF EXISTS vouchers_after_verification ON "vouchers";
DROP FUNCTION IF EXISTS forbid_voucher_after_verification();
DELETE FROM "file_links"
 WHERE file_id IN (SELECT id FROM "files" WHERE kind = 'placard_photo');
UPDATE "files" SET kind = 'evidence' WHERE kind = 'placard_photo';
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo', 'visit_photo'));
