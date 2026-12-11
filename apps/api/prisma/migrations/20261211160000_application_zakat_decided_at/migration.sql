-- The zakat decision of an application keeps when it was made and the approving alem's comment
-- (docs/BUSINESS_RULES.md, the zakat assessment): the decision, its decider and the nisab in force at that
-- moment were already columns; the time and the comment complete the record shown to the office.
ALTER TABLE "applications" ADD COLUMN "zakat_decided_at" TIMESTAMPTZ(6);
ALTER TABLE "applications" ADD COLUMN "zakat_comment" TEXT;
ALTER TABLE "applications" ADD CONSTRAINT "applications_zakat_comment_check"
  CHECK ("zakat_comment" IS NULL OR char_length("zakat_comment") BETWEEN 1 AND 1000);
