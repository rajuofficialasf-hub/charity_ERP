-- A volunteer's gender (docs/BUSINESS_RULES.md, the volunteer's gender): asked at registration, set by
-- the office for a volunteer who registered before, and changed later through an edit request. A
-- female beneficiary's Local দায়ী must be a woman, so the code points at the same gender list as a
-- beneficiary's. Volunteers registered earlier keep no value until the office or the volunteer sets it.
--
-- The list key is an ordinary column held to 'gender' by a check, not a generated column as on the
-- beneficiaries: Prisma writes a column's schema default on every create, and PostgreSQL refuses a
-- value for a generated column, so a generated key would break every new volunteer.
ALTER TABLE "volunteers" ADD COLUMN "gender_code" TEXT;
ALTER TABLE "volunteers" ADD COLUMN "gender_list" TEXT NOT NULL DEFAULT 'gender';
ALTER TABLE "volunteers" ADD CONSTRAINT "volunteers_gender_list_check" CHECK ("gender_list" = 'gender');
ALTER TABLE "volunteers" ADD CONSTRAINT "volunteers_gender_list_gender_code_fkey"
  FOREIGN KEY ("gender_list", "gender_code") REFERENCES "reference_lists"("list_key", "code")
  ON DELETE RESTRICT ON UPDATE NO ACTION;
