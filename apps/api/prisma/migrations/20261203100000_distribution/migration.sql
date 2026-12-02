-- The distribution workflow (docs/database/DATABASE_SCHEMA.md, "Activities, stock and money";
-- docs/DECISION_LOG.md, the distribution workflow's stock and outcomes). The office dispatches a number of packages to a volunteer, the
-- volunteer confirms each dispatch, writes what remains, and records the day's distribution row
-- by row. The counts stay in the append-only stock_movements; a dispatch and the remaining figure
-- are statements that change until they are confirmed or verified, so each has its own table.
-- No row of these tables is ever deleted.

-- One dispatch to a volunteer and its receipt. A receipt is all of its fields or none of them,
-- names at most the packages sent, gives a reason when fewer arrived (the gap counts as lost in
-- transit), and plans the distribution no earlier than the day the packages arrived.
CREATE TABLE "stock_dispatches" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "volunteer_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "dispatched_on" DATE NOT NULL,
    "courier_address" JSONB NOT NULL,
    "note" TEXT,
    "dispatched_by" UUID NOT NULL,
    "received_quantity" INTEGER,
    "received_on" DATE,
    "planned_on" DATE,
    "shortfall_reason" TEXT,
    "received_by" UUID,
    "received_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "stock_dispatches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_dispatches_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "stock_dispatches_courier_address_check" CHECK (jsonb_typeof("courier_address") = 'object'),
    CONSTRAINT "stock_dispatches_note_check" CHECK ("note" IS NULL OR char_length("note") <= 500),
    CONSTRAINT "stock_dispatches_receipt_check" CHECK (
      ("received_quantity" IS NULL AND "received_on" IS NULL AND "planned_on" IS NULL
        AND "shortfall_reason" IS NULL AND "received_by" IS NULL AND "received_at" IS NULL)
      OR ("received_quantity" IS NOT NULL AND "received_on" IS NOT NULL AND "planned_on" IS NOT NULL
        AND "received_by" IS NOT NULL AND "received_at" IS NOT NULL)
    ),
    CONSTRAINT "stock_dispatches_received_quantity_check" CHECK ("received_quantity" BETWEEN 0 AND "quantity"),
    CONSTRAINT "stock_dispatches_shortfall_reason_check" CHECK (
      "received_quantity" IS NULL OR "received_quantity" = "quantity"
      OR char_length(btrim(coalesce("shortfall_reason", ''))) BETWEEN 1 AND 500
    ),
    CONSTRAINT "stock_dispatches_planned_on_check" CHECK ("planned_on" >= "received_on")
);
CREATE INDEX "stock_dispatches_project_id_volunteer_id_idx" ON "stock_dispatches"("project_id", "volunteer_id");
CREATE INDEX "stock_dispatches_volunteer_id_idx" ON "stock_dispatches"("volunteer_id");
CREATE INDEX "stock_dispatches_dispatched_by_idx" ON "stock_dispatches"("dispatched_by");
CREATE INDEX "stock_dispatches_received_by_idx" ON "stock_dispatches"("received_by");
CREATE INDEX "stock_dispatches_created_by_idx" ON "stock_dispatches"("created_by");
CREATE INDEX "stock_dispatches_updated_by_idx" ON "stock_dispatches"("updated_by");
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_dispatched_by_fkey" FOREIGN KEY ("dispatched_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_dispatches" ADD CONSTRAINT "stock_dispatches_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE TRIGGER stock_dispatches_set_updated_at BEFORE UPDATE ON "stock_dispatches" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The volunteer's remaining figure on a project: one current row, changed until an official
-- verifies it, every change audited. A figure above zero says what was done with it.
CREATE TABLE "stock_remainders" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "volunteer_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,
    "reported_by" UUID NOT NULL,
    "reported_at" TIMESTAMPTZ(6) NOT NULL,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "stock_remainders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_remainders_quantity_check" CHECK ("quantity" >= 0),
    CONSTRAINT "stock_remainders_note_check" CHECK (
      ("note" IS NULL OR char_length("note") <= 500)
      AND ("quantity" = 0 OR char_length(btrim(coalesce("note", ''))) > 0)
    ),
    CONSTRAINT "stock_remainders_verified_check" CHECK (("verified_by" IS NULL) = ("verified_at" IS NULL))
);
CREATE UNIQUE INDEX "stock_remainders_project_id_volunteer_id_key" ON "stock_remainders"("project_id", "volunteer_id");
CREATE INDEX "stock_remainders_volunteer_id_idx" ON "stock_remainders"("volunteer_id");
CREATE INDEX "stock_remainders_reported_by_idx" ON "stock_remainders"("reported_by");
CREATE INDEX "stock_remainders_verified_by_idx" ON "stock_remainders"("verified_by");
CREATE INDEX "stock_remainders_created_by_idx" ON "stock_remainders"("created_by");
CREATE INDEX "stock_remainders_updated_by_idx" ON "stock_remainders"("updated_by");
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_reported_by_fkey" FOREIGN KEY ("reported_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "stock_remainders" ADD CONSTRAINT "stock_remainders_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE TRIGGER stock_remainders_set_updated_at BEFORE UPDATE ON "stock_remainders" FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Where a volunteer collects the packages: the courier office and its address.
ALTER TABLE "volunteers" ADD COLUMN "courier_address" JSONB;
ALTER TABLE "volunteers" ADD CONSTRAINT "volunteers_courier_address_check" CHECK ("courier_address" IS NULL OR jsonb_typeof("courier_address") = 'object');

-- A row's link to the group photo activity of its volunteer and day, and a reported death or
-- relocation, which waits until an official confirms or turns it down with a reason.
ALTER TABLE "distributions"
  ADD COLUMN "group_activity_id" UUID,
  ADD COLUMN "reported_status" TEXT,
  ADD COLUMN "report_state" TEXT,
  ADD COLUMN "decided_by" UUID,
  ADD COLUMN "decided_at" TIMESTAMPTZ(6),
  ADD COLUMN "decision_reason" TEXT;
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_reported_status_check" CHECK ("reported_status" IN ('deceased', 'relocated'));
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_state_check" CHECK ("report_state" IN ('pending', 'confirmed', 'declined'));
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_report_check" CHECK (
  ("reported_status" IS NULL) = ("report_state" IS NULL)
  AND (
    ("report_state" IS DISTINCT FROM 'confirmed' AND "report_state" IS DISTINCT FROM 'declined'
      AND "decided_by" IS NULL AND "decided_at" IS NULL AND "decision_reason" IS NULL)
    OR ("report_state" IN ('confirmed', 'declined') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL
      AND char_length(btrim(coalesce("decision_reason", ''))) BETWEEN 1 AND 500)
  )
);
CREATE INDEX "distributions_group_activity_id_idx" ON "distributions"("group_activity_id");
CREATE INDEX "distributions_decided_by_idx" ON "distributions"("decided_by");
CREATE INDEX "distributions_report_state_idx" ON "distributions"("report_state") WHERE "report_state" = 'pending';
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_group_activity_id_fkey" FOREIGN KEY ("group_activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- One group photo activity per volunteer and distribution day: a distribution activity without
-- an application.
CREATE UNIQUE INDEX "activities_distribution_group_key" ON "activities"("project_id", "done_by", "done_on") WHERE "type" = 'distribution' AND "application_id" IS NULL;

-- The remaining figure is the volunteer's statement, so it is no longer a movement: nothing may
-- write a count the stock account would leave out.
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_kind_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_kind_check" CHECK ("kind" IN ('sent', 'received', 'distributed', 'damaged', 'returned'));

-- The stock account reads the remaining figure from the volunteer's statement; the movements
-- still give every other cell. A statement with no movement beside it still shows, so a
-- mismatch is never hidden. The columns stay as they were, so its readers keep working.
CREATE OR REPLACE VIEW stock_balances AS
SELECT coalesce(t.project_id, r.project_id) AS project_id,
       coalesce(t.volunteer_id, r.volunteer_id) AS volunteer_id,
       coalesce(t.item, r.item) AS item,
       coalesce(t.sent, 0)::bigint AS sent,
       coalesce(t.received, 0)::bigint AS received,
       coalesce(t.distributed, 0)::bigint AS distributed,
       coalesce(r.quantity, 0)::bigint AS remaining,
       coalesce(t.damaged, 0)::bigint AS damaged,
       coalesce(t.returned, 0)::bigint AS returned,
       (coalesce(t.sent, 0) = coalesce(t.distributed, 0) + coalesce(r.quantity, 0) + coalesce(t.damaged, 0)) AS balanced
FROM (
  SELECT project_id, volunteer_id, item,
    coalesce(sum(quantity) FILTER (WHERE kind = 'sent'), 0) AS sent,
    coalesce(sum(quantity) FILTER (WHERE kind = 'received'), 0) AS received,
    coalesce(sum(quantity) FILTER (WHERE kind = 'distributed'), 0) AS distributed,
    coalesce(sum(quantity) FILTER (WHERE kind = 'damaged'), 0) AS damaged,
    coalesce(sum(quantity) FILTER (WHERE kind = 'returned'), 0) AS returned
  FROM stock_movements
  GROUP BY project_id, volunteer_id, item
) t
FULL JOIN (
  SELECT project_id, volunteer_id, 'package'::text AS item, quantity FROM stock_remainders
) r
  ON r.project_id = t.project_id AND r.volunteer_id = t.volunteer_id AND r.item = t.item;
