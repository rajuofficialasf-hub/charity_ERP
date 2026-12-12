-- The exams of the dawah classes are taken by the beneficiary alone; the family members attend
-- the classes but sit no exam (docs/BUSINESS_RULES.md, the exams of self-reliance). A result no
-- longer names a family member, so the column, its key and its index go, and one sitting holds
-- one result per beneficiary. A database that already holds a family member's result refuses the
-- change before anything is altered, instead of losing that result: a person exports and removes
-- those rows, marks this migration rolled back (`prisma migrate resolve --rolled-back`) and runs
-- the migrations again.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "exam_results" WHERE "family_member_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'exam_results holds a family member''s exam result; only the beneficiary sits the exams now. Export and remove those rows, mark this migration rolled back and run the migrations again';
  END IF;
END $$;

DROP INDEX "exam_results_exam_id_beneficiary_id_family_member_id_key";
DROP INDEX "exam_results_exam_id_beneficiary_id_key";
DROP INDEX "exam_results_family_member_id_idx";
ALTER TABLE "exam_results" DROP CONSTRAINT "exam_results_family_member_id_fkey";
ALTER TABLE "exam_results" DROP COLUMN "family_member_id";
CREATE UNIQUE INDEX "exam_results_exam_id_beneficiary_id_key"
  ON "exam_results"("exam_id", "beneficiary_id");
