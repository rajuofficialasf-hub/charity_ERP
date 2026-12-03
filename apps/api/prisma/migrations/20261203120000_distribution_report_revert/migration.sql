-- A confirmed death or relocation can be set back by an official, with a reason: the report keeps
-- the state "reverted" and the decision of its last step (docs/database/DATABASE_SCHEMA.md,
-- "distributions"). Every step is audited, so the earlier decision stays in the audit log.
ALTER TABLE "distributions" DROP CONSTRAINT "distributions_report_state_check";
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_state_check" CHECK ("report_state" IN ('pending', 'confirmed', 'declined', 'reverted'));
ALTER TABLE "distributions" DROP CONSTRAINT "distributions_report_check";
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_check" CHECK (
  ("reported_status" IS NULL) = ("report_state" IS NULL)
  AND (
    ("report_state" IS DISTINCT FROM 'confirmed' AND "report_state" IS DISTINCT FROM 'declined'
      AND "report_state" IS DISTINCT FROM 'reverted'
      AND "decided_by" IS NULL AND "decided_at" IS NULL AND "decision_reason" IS NULL)
    OR ("report_state" IN ('confirmed', 'declined', 'reverted') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL
      AND char_length(btrim(coalesce("decision_reason", ''))) BETWEEN 1 AND 500)
  )
);
