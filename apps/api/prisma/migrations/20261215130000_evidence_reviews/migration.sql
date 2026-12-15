-- The decision of the office on one piece of a self-reliance family's purchase evidence: the
-- placard or one voucher, each verified or sent back on its own. A decision is final, so there is
-- one per placard and per voucher, and it is never changed or removed; what is sent again after a
-- return is a new placard or voucher.
CREATE TABLE "evidence_reviews" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "activity_id" UUID,
    "voucher_id" UUID,
    "decision" TEXT NOT NULL,
    "reason" TEXT,
    "decided_by" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "evidence_reviews_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_decision_check"
  CHECK ("decision" IN ('verified', 'returned'));
-- about exactly one thing
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_item_check"
  CHECK (num_nonnulls("activity_id", "voucher_id") = 1);
-- a return says why, and a verification has nothing to say
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_reason_check"
  CHECK (("decision" = 'returned') = ("reason" IS NOT NULL)
         AND ("reason" IS NULL OR length(btrim("reason")) BETWEEN 1 AND 2000));
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_voucher_id_fkey"
  FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "evidence_reviews" ADD CONSTRAINT "evidence_reviews_decided_by_fkey"
  FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE UNIQUE INDEX "evidence_reviews_activity_id_key" ON "evidence_reviews"("activity_id");
CREATE UNIQUE INDEX "evidence_reviews_voucher_id_key" ON "evidence_reviews"("voucher_id");
CREATE INDEX "evidence_reviews_application_id_idx" ON "evidence_reviews"("application_id");
CREATE INDEX "evidence_reviews_decided_by_idx" ON "evidence_reviews"("decided_by");

-- The evidence verified before, as a whole, reads like the evidence verified one by one: a
-- decision for each of its vouchers, and one for its placard by the same person at the same time.
INSERT INTO "evidence_reviews" ("id", "application_id", "voucher_id", "decision", "decided_by", "decided_at")
SELECT gen_random_uuid(), v."application_id", v."id", 'verified', v."verified_by", v."verified_at"
  FROM "vouchers" v
  JOIN "applications" a ON a."id" = v."application_id"
 WHERE a."stage" = 'verified' AND v."status" = 'verified'
   AND v."verified_by" IS NOT NULL AND v."verified_at" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "activities" p WHERE p."application_id" = a."id" AND p."type" = 'purchase');
INSERT INTO "evidence_reviews" ("id", "application_id", "activity_id", "decision", "decided_by", "decided_at")
SELECT gen_random_uuid(), p."application_id", p."id", 'verified', r."decided_by", r."decided_at"
  FROM "activities" p
  JOIN LATERAL (
    SELECT e."decided_by", e."decided_at" FROM "evidence_reviews" e
     WHERE e."application_id" = p."application_id" AND e."voucher_id" IS NOT NULL
     ORDER BY e."decided_at" DESC, e."id" LIMIT 1
  ) r ON true
 WHERE p."type" = 'purchase';

CREATE TRIGGER evidence_reviews_append_only BEFORE UPDATE OR DELETE ON "evidence_reviews"
  FOR EACH ROW EXECUTE FUNCTION forbid_log_change();
CREATE TRIGGER evidence_reviews_no_truncate BEFORE TRUNCATE ON "evidence_reviews"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_log_change();

-- a new link to a locked voucher, to a placard the office decided on, or to the purchase of an
-- application whose evidence is complete
CREATE OR REPLACE FUNCTION forbid_link_to_locked_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type = 'voucher' AND EXISTS (
    SELECT 1 FROM vouchers WHERE id = NEW.entity_id AND locked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'evidence_locked' USING ERRCODE = '23514';
  END IF;
  IF NEW.entity_type = 'activity' AND (
    EXISTS (SELECT 1 FROM evidence_reviews WHERE activity_id = NEW.entity_id)
    OR EXISTS (
      SELECT 1 FROM activities a JOIN applications p ON p.id = a.application_id
       WHERE a.id = NEW.entity_id AND a.type = 'purchase' AND p.stage = 'verified'
    )
  ) THEN
    RAISE EXCEPTION 'evidence_locked' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- A follow-up is a comment with an optional photo: how the official checked is no longer asked.
-- The follow-ups recorded before keep their method.
ALTER TABLE "followup_evaluations" ALTER COLUMN "method" DROP NOT NULL;
