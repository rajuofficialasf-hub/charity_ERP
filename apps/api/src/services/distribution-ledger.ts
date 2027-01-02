import { uuidv7 } from '@css/shared';
import { HANDOVER_OUTCOMES } from '@css/shared/distribution';
import { PER_UNIT_WORKFLOWS } from '@css/shared/projects';
import type { Tx } from '../core/prisma.service.js';

/**
 * Posts the fixed cost of one application to the budget's spent bucket, at the project's cost per
 * beneficiary: a distributed application's refers to the row that handed its package over, a
 * house's to the update that ended its last stage. On work counted in units the cost is per unit,
 * times the units given, never more than those fixed at the approval: a completed hand-over gives
 * them all, while a session closed with a part given books only that part. An application
 * posts once
 * (the database's unique index decides a repeat), and a project without a cost per beneficiary,
 * or with a cost of 0, posts nothing: the ledger keeps no row of no money. Answers whether a row
 * was written.
 */
export async function postFixedCost(
  tx: Tx,
  applicationId: string,
  actor: string,
): Promise<boolean> {
  const written = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO budget_ledger (id, project_id, application_id, bucket, amount, reference_type,
                               reference_id, created_by)
    SELECT ${uuidv7()}::uuid, a.project_id, a.id, 'spent', cost.amount, 'activity',
           proof.id, ${actor}::uuid
      FROM applications a
      JOIN projects p ON p.id = a.project_id
      JOIN workflow_definitions d ON d.id = p.workflow_definition_id
      CROSS JOIN LATERAL (
        SELECT p.cost_per_beneficiary
               * CASE WHEN d.key = ANY(${PER_UNIT_WORKFLOWS}::text[])
                      THEN least(a.approved_units, (
                        SELECT coalesce(sum(m.quantity), 0)
                          FROM stock_movements m
                          JOIN activities g ON g.id = m.activity_id
                         WHERE m.kind = 'distributed' AND g.application_id = a.id))
                      ELSE 1 END
               AS amount
      ) cost
      JOIN LATERAL (
        SELECT t.id FROM activities t
         WHERE t.application_id = a.id
           AND (t.type = 'distribution' AND t.outcome = ANY(${HANDOVER_OUTCOMES}::text[])
             OR t.type = 'construction' AND t.outcome = 'stage_done' AND t.withdrawn_at IS NULL)
         -- the first handover of a distribution; the last finished stage of a house
         ORDER BY CASE WHEN t.type = 'distribution' THEN t.id END, t.id DESC LIMIT 1
      ) proof ON true
     WHERE a.id = ${applicationId}::uuid AND cost.amount > 0
    ON CONFLICT (application_id) WHERE bucket = 'spent' AND reference_type = 'activity' DO NOTHING
    RETURNING id`;
  return written.length > 0;
}
