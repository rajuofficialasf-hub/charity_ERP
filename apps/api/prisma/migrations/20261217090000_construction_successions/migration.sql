-- The decision on a house whose owner died or moved away during the construction
-- (docs/database/DATABASE_SCHEMA.md, "construction_successions"): who of the family receives it
-- while the same application goes on, or that it closes as not built. A later decision on the same
-- house is a new row; the newest one stands.
CREATE TABLE "construction_successions" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "family_member_id" UUID,
    "receiver_name" TEXT,
    "relationship_list" TEXT DEFAULT 'relationship',
    "relationship_code" TEXT,
    "reason" TEXT NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL,
    "decided_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "construction_successions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_family_member_id_fkey"
  FOREIGN KEY ("family_member_id") REFERENCES "beneficiary_family_members"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_relationship_list_relationship_co_fkey"
  FOREIGN KEY ("relationship_list", "relationship_code") REFERENCES "reference_lists"("list_key", "code") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_decided_by_fkey"
  FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_updated_by_fkey"
  FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

CREATE INDEX "construction_successions_application_id_idx" ON "construction_successions"("application_id");
CREATE INDEX "construction_successions_family_member_id_idx" ON "construction_successions"("family_member_id");
CREATE INDEX "construction_successions_relationship_idx" ON "construction_successions"("relationship_list", "relationship_code");
CREATE INDEX "construction_successions_decided_by_idx" ON "construction_successions"("decided_by");
CREATE INDEX "construction_successions_created_by_idx" ON "construction_successions"("created_by");
CREATE INDEX "construction_successions_updated_by_idx" ON "construction_successions"("updated_by");

ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_status_check"
  CHECK ("status" IN ('deceased', 'relocated'));
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_outcome_check"
  CHECK ("outcome" IN ('family_member', 'not_built'));
-- a house somebody receives names them; a house not built names nobody
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_receiver_check"
  CHECK (("outcome" = 'family_member' AND "receiver_name" IS NOT NULL AND length(btrim("receiver_name")) > 0)
         OR ("outcome" = 'not_built' AND "receiver_name" IS NULL AND "family_member_id" IS NULL
             AND "relationship_code" IS NULL));
ALTER TABLE "construction_successions" ADD CONSTRAINT "construction_successions_reason_check"
  CHECK (length(btrim("reason")) BETWEEN 1 AND 1000);
