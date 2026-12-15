-- The purchase evidence of a self-reliance application and its lock. The placard photo (the
-- beneficiary with the materials) is a file kind of its own, linked to the purchase activity.
-- Once the application's stage is `verified`, its evidence holds: no new voucher and no new photo
-- on the purchase or on a voucher, and a locked file is neither unlinked, nor changed in what it
-- is, nor removed. The services refuse the same first; these triggers hold every other route.
-- What the processing and the move to the NAS write on a file (the driver that holds it, the
-- thumbnails, the dimensions, the picture's hash, the scan, and the capture time and position read
-- from its bytes, which the sha256 already holds) stays allowed on a locked file.
ALTER TABLE "files" DROP CONSTRAINT "files_kind_check";
ALTER TABLE "files"
  ADD CONSTRAINT "files_kind_check"
  CHECK ("kind" IN ('distribution_proof', 'construction_proof', 'evidence', 'voucher', 'payment_copy', 'document', 'animal_photo', 'profile_photo', 'nid_photo', 'media_asset', 'export', 'issue_photo', 'form_photo', 'cover_photo', 'problem_report_photo', 'visit_photo', 'placard_photo'));

-- a voucher of an application whose evidence is verified
CREATE FUNCTION forbid_voucher_after_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.application_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM applications WHERE id = NEW.application_id AND stage = 'verified'
  ) THEN
    RAISE EXCEPTION 'evidence_locked' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER vouchers_after_verification BEFORE INSERT ON "vouchers"
  FOR EACH ROW EXECUTE FUNCTION forbid_voucher_after_verification();

-- a new link to a locked voucher, or to the purchase of an application whose evidence is verified
CREATE FUNCTION forbid_link_to_locked_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type = 'voucher' AND EXISTS (
    SELECT 1 FROM vouchers WHERE id = NEW.entity_id AND locked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'evidence_locked' USING ERRCODE = '23514';
  END IF;
  IF NEW.entity_type = 'activity' AND EXISTS (
    SELECT 1 FROM activities a JOIN applications p ON p.id = a.application_id
     WHERE a.id = NEW.entity_id AND a.type = 'purchase' AND p.stage = 'verified'
  ) THEN
    RAISE EXCEPTION 'evidence_locked' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER file_links_locked_evidence BEFORE INSERT ON "file_links"
  FOR EACH ROW EXECUTE FUNCTION forbid_link_to_locked_evidence();

-- a link of a locked file is neither moved nor removed
CREATE FUNCTION forbid_locked_link_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM files WHERE id = OLD.file_id AND locked_at IS NOT NULL) THEN
    RAISE EXCEPTION 'file_locked' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER file_links_locked BEFORE UPDATE OR DELETE ON "file_links"
  FOR EACH ROW EXECUTE FUNCTION forbid_locked_link_change();

-- a locked file is never removed, and what it is never changes
CREATE FUNCTION forbid_locked_file_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.locked_at IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE'
     OR NEW.locked_at IS DISTINCT FROM OLD.locked_at
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.mime IS DISTINCT FROM OLD.mime
     OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
     OR NEW.bucket IS DISTINCT FROM OLD.bucket
     OR NEW.object_key IS DISTINCT FROM OLD.object_key
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'file_locked' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER files_locked BEFORE UPDATE OR DELETE ON "files"
  FOR EACH ROW EXECUTE FUNCTION forbid_locked_file_change();
