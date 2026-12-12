-- Reverses 20261212150000_exam_beneficiary_only (every migration ships its hand-written reverse,
-- docs/architecture/ADR/ADR-003-prisma-with-down-sql.md): the family member's column comes back
-- empty, with its key, its index and the two partial unique indexes of the first schema.
DROP INDEX "exam_results_exam_id_beneficiary_id_key";
ALTER TABLE "exam_results" ADD COLUMN "family_member_id" UUID;
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_family_member_id_fkey"
  FOREIGN KEY ("family_member_id") REFERENCES "beneficiary_family_members"("id")
  ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "exam_results_family_member_id_idx" ON "exam_results"("family_member_id");
CREATE UNIQUE INDEX "exam_results_exam_id_beneficiary_id_key"
  ON "exam_results"("exam_id", "beneficiary_id") WHERE (family_member_id IS NULL);
CREATE UNIQUE INDEX "exam_results_exam_id_beneficiary_id_family_member_id_key"
  ON "exam_results"("exam_id", "beneficiary_id", "family_member_id")
  WHERE (family_member_id IS NOT NULL);
