import { uuidv7 } from '@css/shared';
import { HANDOVER_OUTCOMES } from '@css/shared/distribution';
import type { Tx } from '../core/prisma.service.js';

/**
 * Posts one distributed application's cost to the budget's spent bucket, at the project's cost
 * per beneficiary, referring to the row that handed its package over. An application posts once
 * (the database's unique index decides a repeat), and a project without a cost per beneficiary,
 * or with a cost of 0, posts nothing: the ledger keeps no row of no money. Answers whether a row
 * was written.
 */
export async function postDistributionCost(
  tx: Tx,
  applicationId: string,
  actor: string,
): Promise<boolean> {
  const written = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO budget_ledger (id, project_id, application_id, bucket, amount, reference_type,
                               reference_id, created_by)
    SELECT ${uuidv7()}::uuid, a.project_id, a.id, 'spent', p.cost_per_beneficiary, 'activity',
           handover.id, ${actor}::uuid
      FROM applications a
      JOIN projects p ON p.id = a.project_id
      JOIN LATERAL (
        SELECT t.id FROM activities t
         WHERE t.application_id = a.id AND t.type = 'distribution'
           AND t.outcome = ANY(${HANDOVER_OUTCOMES}::text[])
         ORDER BY t.id LIMIT 1
      ) handover ON true
     WHERE a.id = ${applicationId}::uuid AND p.cost_per_beneficiary > 0
    ON CONFLICT (application_id) WHERE bucket = 'spent' AND reference_type = 'activity' DO NOTHING
    RETURNING id`;
  return written.length > 0;
}
