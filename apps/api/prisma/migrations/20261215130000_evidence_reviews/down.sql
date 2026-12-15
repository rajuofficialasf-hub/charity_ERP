-- Reverses 20261215130000_evidence_reviews (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md). The older schema has no decision per
-- piece of evidence: the table goes with its reasons, the vouchers keep their status and their
-- lock, and the audit log keeps every decision. It also asks every follow-up for a method, so one
-- recorded without it is given the first of the two, a visit.
UPDATE "followup_evaluations" SET "method" = 'visit' WHERE "method" IS NULL;
ALTER TABLE "followup_evaluations" ALTER COLUMN "method" SET NOT NULL;

CREATE OR REPLACE FUNCTION forbid_link_to_locked_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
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

DROP TABLE IF EXISTS "evidence_reviews";
