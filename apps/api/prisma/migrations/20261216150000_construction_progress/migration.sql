-- The daily progress of a house (docs/database/DATABASE_SCHEMA.md, "activities"): an update can be
-- taken back, by its writer the same day or by the office moving the house back with a reason, and
-- stays in the history; and an update says how many photos follow it from the phone.
ALTER TABLE "activities" ADD COLUMN "photos_expected" INTEGER;
ALTER TABLE "activities" ADD COLUMN "withdrawn_at" TIMESTAMPTZ(6);
ALTER TABLE "activities" ADD COLUMN "withdrawn_by" UUID;
ALTER TABLE "activities" ADD COLUMN "withdrawn_reason" TEXT;

ALTER TABLE "activities" ADD CONSTRAINT "activities_withdrawn_by_fkey"
  FOREIGN KEY ("withdrawn_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "activities_withdrawn_by_idx" ON "activities"("withdrawn_by");

ALTER TABLE "activities" ADD CONSTRAINT "activities_photos_expected_check"
  CHECK ("photos_expected" IS NULL OR "photos_expected" BETWEEN 0 AND 10);
-- taken back by somebody, at a time, and a reason only then
ALTER TABLE "activities" ADD CONSTRAINT "activities_withdrawn_check"
  CHECK (("withdrawn_at" IS NULL) = ("withdrawn_by" IS NULL)
         AND ("withdrawn_reason" IS NULL
              OR ("withdrawn_at" IS NOT NULL AND length(btrim("withdrawn_reason")) BETWEEN 1 AND 1000)));
