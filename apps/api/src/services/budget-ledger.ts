import { uuidv7 } from '@css/shared';
import { signedPaisa, type LedgerBucket } from '@css/shared/projects';
import type { Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

/**
 * The one writer of the budget ledger (docs/database/DATABASE_SCHEMA.md, "budget_ledger"). The
 * ledger is append-only: a correction is a new row, either the reversal of a row (its amount
 * negated, naming the row it cancels, which the database checks) or the difference between what
 * the ledger holds and what it should hold.
 */

/** What a row refers to; a reversal refers to what the row it cancels refers to. */
export type LedgerReference =
  'project' | 'application' | 'activity' | 'expense_claim' | 'payment' | 'voucher' | 'opening';

export interface LedgerEntry {
  projectId: string;
  applicationId?: string | null;
  bucket: LedgerBucket;
  /** A signed decimal amount, never zero. */
  amount: string;
  referenceType: LedgerReference;
  referenceId: string;
  note?: string | null;
}

/** The states in which an application holds its approval, with its cost counted as approved. */
const HOLDING_STATES = ['approved', 'implementation', 'completed'];

/** Writes the given rows in one statement and answers their ids, in the order given. */
export async function post(
  tx: Tx,
  entries: readonly LedgerEntry[],
  actor: string,
): Promise<string[]> {
  if (!entries.length) return [];
  const ids = entries.map(() => uuidv7());
  await tx.$executeRaw`
    INSERT INTO budget_ledger (id, project_id, application_id, bucket, amount, reference_type,
                               reference_id, note, created_by)
    SELECT e.id, e.project_id, e.application_id, e.bucket, e.amount, e.reference_type,
           e.reference_id, e.note, ${actor}::uuid
      FROM unnest(${ids}::uuid[], ${entries.map((e) => e.projectId)}::uuid[],
                  ${entries.map((e) => e.applicationId ?? null)}::uuid[],
                  ${entries.map((e) => e.bucket)}::text[],
                  ${entries.map((e) => e.amount)}::numeric[],
                  ${entries.map((e) => e.referenceType)}::text[],
                  ${entries.map((e) => e.referenceId)}::uuid[],
                  ${entries.map((e) => e.note ?? null)}::text[])
        AS e(id, project_id, application_id, bucket, amount, reference_type, reference_id, note)`;
  return ids;
}

/**
 * Cancels the given rows, each with a row of its amount negated that names it. A row is cancelled
 * once: a second reversal of the same row is refused by the database. Answers how many it wrote.
 */
export async function reverse(
  tx: Tx,
  rowIds: readonly string[],
  actor: string,
  note: string | null = null,
): Promise<number> {
  if (!rowIds.length) return 0;
  return tx.$executeRaw`
    INSERT INTO budget_ledger (id, project_id, application_id, fund_source_id, bucket, amount,
                               reference_type, reference_id, reverses_id, note, created_by)
    SELECT n.id, l.project_id, l.application_id, l.fund_source_id, l.bucket, -l.amount,
           l.reference_type, l.reference_id, l.id, ${note}, ${actor}::uuid
      FROM unnest(${rowIds.map(() => uuidv7())}::uuid[], ${rowIds}::uuid[]) AS n(id, original)
      JOIN budget_ledger l ON l.id = n.original`;
}

/**
 * Brings the project's Allocated to its planned budget (the cost per beneficiary times the target)
 * with one row of the difference; a cancelled project plans nothing, and a project whose budget is
 * not set yet plans 0. Writes nothing when the two already agree. The caller has written the
 * project's row in the same transaction, so it holds the project's lock.
 */
export async function syncAllocated(tx: Tx, projectId: string, actor: string): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id,
                               created_by)
    SELECT ${uuidv7()}::uuid, p.id, 'allocated', d.difference, 'project', p.id, ${actor}::uuid
      FROM projects p
      CROSS JOIN LATERAL (
        SELECT CASE WHEN p.status = 'cancelled' THEN 0
                    ELSE coalesce(p.cost_per_beneficiary * p.target_beneficiaries, 0) END
               - coalesce((SELECT sum(l.amount) FROM budget_ledger l
                            WHERE l.project_id = p.id AND l.bucket = 'allocated'), 0)
               AS difference
      ) d
     WHERE p.id = ${projectId}::uuid AND d.difference <> 0`;
}

/** The applications whose Approved to reconcile: one, or every one of a project. */
export type ApprovedScope = { applicationId: string } | { projectId: string };

/**
 * Keeps Approved equal to the cost of the applications that hold their approval: approved, in
 * implementation or completed, or delivered (a Spent row) before their project's close closed them.
 * An application that holds it and has no open Approved row gets one at the project's cost of this
 * moment (none while the cost is not set or is 0); one that no longer holds it has its open rows
 * reversed. The same rule covers an approval, a pull from the waitlist, a move back to the
 * waitlist, a confirmed death, a project's close and its reopen. The caller holds the locks of the
 * applications it moved. Answers how many rows it wrote.
 */
export async function syncApproved(tx: Tx, scope: ApprovedScope, actor: string): Promise<number> {
  const where =
    'applicationId' in scope
      ? Prisma.sql`a.id = ${scope.applicationId}::uuid`
      : Prisma.sql`a.project_id = ${scope.projectId}::uuid`;
  const rows = await tx.$queryRaw<
    { id: string; project_id: string; cost: string | null; holds: boolean; open: string[] }[]
  >`
    SELECT x.* FROM (
      SELECT a.id, a.project_id, p.cost_per_beneficiary::text AS cost,
             (a.status = ANY(${HOLDING_STATES}::text[])
               OR EXISTS (SELECT 1 FROM budget_ledger s
                           WHERE s.application_id = a.id AND s.bucket = 'spent')) AS holds,
             ARRAY(SELECT l.id FROM budget_ledger l
                    WHERE l.application_id = a.id AND l.bucket = 'approved'
                      AND l.reverses_id IS NULL
                      AND NOT EXISTS (SELECT 1 FROM budget_ledger r WHERE r.reverses_id = l.id)
                    ORDER BY l.id) AS open
        FROM applications a
        JOIN projects p ON p.id = a.project_id
       WHERE ${where}
    ) x
     WHERE x.holds <> (cardinality(x.open) > 0)`;
  const approvals: LedgerEntry[] = [];
  const cancelled: string[] = [];
  for (const row of rows) {
    if (!row.holds) cancelled.push(...row.open);
    else if (row.cost !== null && signedPaisa(row.cost) > 0n)
      approvals.push({
        projectId: row.project_id,
        applicationId: row.id,
        bucket: 'approved',
        amount: row.cost,
        referenceType: 'application',
        referenceId: row.id,
      });
  }
  await post(tx, approvals, actor);
  return approvals.length + (await reverse(tx, cancelled, actor));
}
