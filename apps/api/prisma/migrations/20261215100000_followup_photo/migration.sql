-- The photo an official takes when checking on a beneficiary after the help: a file kind of its
-- own, linked to the follow-up evaluation, read by the officials who see the follow-ups.
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo', 'visit_photo', 'placard_photo', 'followup_photo'));
