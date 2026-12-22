import { uuidv7 } from '@css/shared';
import { HANDOVER_OUTCOMES } from '@css/shared/distribution';
import {
  applicationCostPaisa,
  budgetsPerUnit,
  fromPaisa,
  signedPaisa,
  type LedgerBucket,
  type LedgerReference,
} from '@css/shared/projects';
import type { Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

/**
 * The one writer of the budget ledger (docs/database/DATABASE_SCHEMA.md, "budget_ledger"). The
 * ledger is append-only: a correction is a new row, either the reversal of a row (its amount
 * negated, naming the row it cancels, which the database checks) or the difference between what
 * the ledger holds and what it should hold.
 */

export type { LedgerReference };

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
export const HOLDING_STATES = ['approved', 'implementation', 'completed'];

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
 * Keeps each application's Approved equal to what it costs the budget while it holds its approval:
 * the amount spent on it once it is delivered (its Spent rows), and the project's current cost per
 * beneficiary before that (nothing while the cost is not set or is 0); on work counted in units
 * that cost is per unit, times the units fixed at the approval. An application holds its
 * approval while approved, in implementation or completed, or once delivered, and also when its
 * project's close closed it after its package was handed over; otherwise it holds nothing. Where
 * the open Approved row differs from that amount, the open row is reversed and the amount posted
 * again, so the same rule covers an approval, a pull from the waitlist, a move back to the
 * waitlist, a confirmed death, a change of the cost, a project's close and its reopen. One
 * reconciliation of a project runs at a time. Answers how many rows it wrote.
 */
export async function syncApproved(tx: Tx, scope: ApprovedScope, actor: string): Promise<number> {
  const projectId =
    'projectId' in scope
      ? scope.projectId
      : (
          await tx.$queryRaw<{ project_id: string }[]>`
            SELECT project_id FROM applications WHERE id = ${scope.applicationId}::uuid`
        )[0]?.project_id;
  if (!projectId) return 0;
  await tx.$queryRaw`SELECT 1 AS held FROM pg_advisory_xact_lock(hashtextextended(${`ledger:${projectId}`}, 0))`;
  const where =
    'applicationId' in scope
      ? Prisma.sql`a.id = ${scope.applicationId}::uuid`
      : Prisma.sql`a.project_id = ${scope.projectId}::uuid`;
  const rows = await tx.$queryRaw<
    {
      id: string;
      cost: string | null;
      units: number | null;
      workflow: string;
      spent: string | null;
      approved_state: boolean;
      net: string;
      open: string[];
    }[]
  >`
    SELECT x.* FROM (
      SELECT a.id, p.cost_per_beneficiary::text AS cost, a.approved_units AS units, d.key AS workflow,
             (SELECT sum(s.amount)::text FROM budget_ledger s
               WHERE s.application_id = a.id AND s.bucket = 'spent') AS spent,
             (a.status = ANY(${HOLDING_STATES}::text[])
               OR (a.status = 'closed' AND a.outcome = ANY(${HANDOVER_OUTCOMES}::text[])))
               AS approved_state,
             (SELECT coalesce(sum(l.amount), 0)::text FROM budget_ledger l
               WHERE l.application_id = a.id AND l.bucket = 'approved') AS net,
             ARRAY(SELECT l.id FROM budget_ledger l
                    WHERE l.application_id = a.id AND l.bucket = 'approved'
                      AND l.reverses_id IS NULL
                      AND NOT EXISTS (SELECT 1 FROM budget_ledger r WHERE r.reverses_id = l.id)
                    ORDER BY l.id) AS open
        FROM applications a
        JOIN projects p ON p.id = a.project_id
        JOIN workflow_definitions d ON d.id = p.workflow_definition_id
       WHERE ${where}
    ) x
     WHERE x.approved_state OR x.spent IS NOT NULL OR x.net::numeric <> 0`;
  const approvals: LedgerEntry[] = [];
  const cancelled: string[] = [];
  for (const row of rows) {
    const due = approvedAmount(row);
    if (signedPaisa(row.net) === due) continue;
    cancelled.push(...row.open);
    if (due > 0n)
      approvals.push({
        projectId,
        applicationId: row.id,
        bucket: 'approved',
        amount: fromPaisa(due),
        referenceType: 'application',
        referenceId: row.id,
      });
  }
  const reversed = await reverse(tx, cancelled, actor);
  await post(tx, approvals, actor);
  return reversed + approvals.length;
}

/** What an application's Approved should hold, in paisa. */
function approvedAmount(row: {
  cost: string | null;
  units: number | null;
  workflow: string;
  spent: string | null;
  approved_state: boolean;
}): bigint {
  if (row.spent !== null) return signedPaisa(row.spent);
  if (!row.approved_state) return 0n;
  return applicationCostPaisa(row.cost, budgetsPerUnit(row.workflow), row.units);
}

/**
 * Keeps a volunteer's expense claim in the Volunteer Expense Claimed bucket at what it asks of the
 * budget: its total while it is sent, its verified total once verified or paid, and nothing as a
 * draft, sent back or rejected. A change to nothing cancels the claim's open rows; any other change
 * posts the difference. The caller holds the claim's row lock. Answers how many rows it wrote.
 */
export async function syncClaimed(tx: Tx, claimId: string, actor: string): Promise<number> {
  const [row] = await tx.$queryRaw<
    {
      project_id: string;
      status: string;
      total: string;
      verified_total: string | null;
      net: string;
      open: string[];
    }[]
  >`
    SELECT c.project_id, c.status, c.total::text AS total, c.verified_total::text AS verified_total,
           (SELECT coalesce(sum(l.amount), 0)::text FROM budget_ledger l
             WHERE l.reference_type = 'expense_claim' AND l.reference_id = c.id
               AND l.bucket = 'expense_claimed') AS net,
           ARRAY(SELECT l.id FROM budget_ledger l
                  WHERE l.reference_type = 'expense_claim' AND l.reference_id = c.id
                    AND l.bucket = 'expense_claimed' AND l.reverses_id IS NULL
                    AND NOT EXISTS (SELECT 1 FROM budget_ledger r WHERE r.reverses_id = l.id)
                  ORDER BY l.id) AS open
      FROM expense_claims c
     WHERE c.id = ${claimId}::uuid`;
  if (!row) return 0;
  const due =
    row.status === 'submitted'
      ? signedPaisa(row.total)
      : row.status === 'verified' || row.status === 'paid'
        ? signedPaisa(row.verified_total ?? row.total)
        : 0n;
  const net = signedPaisa(row.net);
  if (due === net) return 0;
  if (due === 0n) return reverse(tx, row.open, actor);
  await post(
    tx,
    [
      {
        projectId: row.project_id,
        bucket: 'expense_claimed',
        amount: fromPaisa(due - net),
        referenceType: 'expense_claim',
        referenceId: claimId,
      },
    ],
    actor,
  );
  return 1;
}

/**
 * Brings the whole budget of a project in line after its cost, its target or its state changed:
 * Allocated to the planned budget, and Approved to the cost its applications now carry.
 */
export async function syncBudget(tx: Tx, projectId: string, actor: string): Promise<void> {
  await syncAllocated(tx, projectId, actor);
  await syncApproved(tx, { projectId }, actor);
}
