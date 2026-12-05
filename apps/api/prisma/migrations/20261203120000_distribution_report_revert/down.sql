-- Reverses 20261203120000_distribution_report_revert (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md).
-- A report set back reads as confirmed again; the audit log keeps the step that set it back.
UPDATE "distributions" SET "report_state" = 'confirmed' WHERE "report_state" = 'reverted';
ALTER TABLE "distributions" DROP CONSTRAINT "distributions_report_check";
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_check" CHECK (
  ("reported_status" IS NULL) = ("report_state" IS NULL)
  AND (
    ("report_state" IS DISTINCT FROM 'confirmed' AND "report_state" IS DISTINCT FROM 'declined'
      AND "decided_by" IS NULL AND "decided_at" IS NULL AND "decision_reason" IS NULL)
    OR ("report_state" IN ('confirmed', 'declined') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL
      AND char_length(btrim(coalesce("decision_reason", ''))) BETWEEN 1 AND 500)
  )
);
ALTER TABLE "distributions" DROP CONSTRAINT "distributions_report_state_check";
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_state_check" CHECK ("report_state" IN ('pending', 'confirmed', 'declined'));
