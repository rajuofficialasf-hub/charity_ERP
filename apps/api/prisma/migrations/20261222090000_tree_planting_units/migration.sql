-- The saplings of a tree planting application (docs/database/DATABASE_SCHEMA.md, "applications",
-- "site_verifications"): the kind the applicant chose and the saplings asked, written from the
-- form's answers; the saplings fixed at the approval; the official's request for another visit;
-- and the saplings a visit recommends. Each number is a whole number from 1 to 100,000, the
-- bound of a dispatch's quantity.
ALTER TABLE "applications"
  ADD COLUMN "kind_code" TEXT,
  ADD COLUMN "requested_units" INTEGER,
  ADD COLUMN "approved_units" INTEGER,
  ADD COLUMN "revisit_requested_at" TIMESTAMPTZ(6),
  ADD COLUMN "revisit_requested_by" UUID,
  ADD COLUMN "revisit_comment" TEXT;
ALTER TABLE "applications" ADD CONSTRAINT "applications_revisit_requested_by_fkey" FOREIGN KEY ("revisit_requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "applications_revisit_requested_by_idx" ON "applications"("revisit_requested_by");
ALTER TABLE "applications" ADD CONSTRAINT "applications_units_check"
  CHECK (("requested_units" IS NULL OR "requested_units" BETWEEN 1 AND 100000)
     AND ("approved_units" IS NULL OR "approved_units" BETWEEN 1 AND 100000));
-- a request for another visit names who asked and why, or none of the three is set
ALTER TABLE "applications" ADD CONSTRAINT "applications_revisit_check"
  CHECK (("revisit_requested_at" IS NULL) = ("revisit_requested_by" IS NULL)
     AND ("revisit_requested_at" IS NULL) = ("revisit_comment" IS NULL)
     AND ("revisit_comment" IS NULL OR btrim("revisit_comment") <> ''));

ALTER TABLE "site_verifications" ADD COLUMN "recommended_units" INTEGER;
-- the visit of a volunteer who decides the application with it: applied once its photos are stored
ALTER TABLE "site_verifications" ADD COLUMN "direct_decision" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "site_verifications" ADD CONSTRAINT "site_verifications_recommended_units_check"
  CHECK ("recommended_units" IS NULL OR "recommended_units" BETWEEN 1 AND 100000);
