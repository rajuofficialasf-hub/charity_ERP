import {
  ADVANCE_RETURN,
  ADVANCED_WHILE,
  type ReturnedMoney,
  returnedMoney,
} from '@css/shared/expenses';
import { RETURN_ALERT_KIND } from '@css/shared/projects';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { AlertsService } from './alerts.js';

// The money work paid ahead returns (docs/BUSINESS_RULES.md, "Safe water"): the settlement books
// what is to return in the ledger, and each amount that came back is a payment of its own type
// that moves no bucket. What is still out is the one less the other; a cancelled record is kept
// and counts no more.

/** The records of returned money that count: those nobody cancelled. */
export const LIVE_RETURN = { type: ADVANCE_RETURN, cancelledAt: null } as const;

/** The returned money of an application against the records of what came back. */
export async function readReturns(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<ReturnedMoney> {
  const [booked, back] = await Promise.all([
    db.budgetLedger.aggregate({
      where: { applicationId, bucket: 'returned' },
      _sum: { amount: true },
    }),
    db.payment.findMany({ where: { applicationId, ...LIVE_RETURN }, select: { amount: true } }),
  ]);
  return returnedMoney(
    booked._sum.amount?.toFixed(2) ?? '0.00',
    back.map((p) => p.amount.toFixed(2)),
  );
}

/** The returned money still out across a session, and on how many of its applications. */
export async function returnsOutstanding(
  tx: Tx | PrismaService,
  projectId: string,
): Promise<{ amount: string; applications: number }> {
  const [row] = await tx.$queryRaw<{ amount: string; applications: number }[]>`
    SELECT coalesce(sum(o.out), 0)::numeric(14, 2)::text AS amount,
           count(*) FILTER (WHERE o.out > 0)::int AS applications
      FROM (SELECT greatest(sum(l.amount) - coalesce((
                     SELECT sum(p.amount) FROM payments p
                      WHERE p.application_id = l.application_id
                        AND p.type = ${ADVANCE_RETURN} AND p.cancelled_at IS NULL), 0), 0) AS out
              FROM budget_ledger l
             WHERE l.project_id = ${projectId}::uuid AND l.bucket = 'returned'
               AND l.application_id IS NOT NULL
             GROUP BY l.application_id) o`;
  return row!;
}

const nothingOut = (amount: string): boolean => Number(amount) === 0;

/**
 * Brings the session's alert of returned money in step with what is still out: an open one is
 * closed once everything came back, and otherwise told the new figures; none is opened unless the
 * caller says so (the close with money out, a record cancelled on a closed session).
 */
export async function syncReturnAlert(
  tx: Tx,
  alerts: AlertsService,
  input: { projectId: string; actor: string; now: Date; open: boolean },
): Promise<void> {
  const out = await returnsOutstanding(tx, input.projectId);
  const standing = await alerts.openAbout(tx, RETURN_ALERT_KIND, input.projectId);
  if (nothingOut(out.amount)) {
    if (standing) await alerts.resolveBySystem(tx, standing, input.now);
    return;
  }
  const details = { amount: out.amount, count: out.applications };
  if (standing) await alerts.refresh(tx, standing, { details });
  else if (input.open)
    await alerts.raise(tx, {
      kind: RETURN_ALERT_KIND,
      projectId: input.projectId,
      subject: { type: 'project', id: input.projectId },
      details,
      actorId: input.actor,
    });
}

/**
 * The close guard of the advances: no application still in work holds an advance. Work that
 * stopped is closed as not installed first, which settles what was sent for it.
 */
export async function advancesSettled(tx: Tx, projectId: string): Promise<boolean> {
  const working = await tx.application.count({
    where: {
      projectId,
      status: { in: [...ADVANCED_WHILE] },
      paymentsApplication: { some: { type: 'advance' } },
    },
  });
  return working === 0;
}

/**
 * The close guard of the returned money: with nothing out it passes; with money still to come
 * back it passes only with the Program Manager's reason, which is audited with the figures and
 * raises the alert of the session (one still open from an earlier close takes the new figures).
 */
export async function returnsAtClose(
  tx: Tx,
  audit: AuditWriter,
  alerts: AlertsService,
  input: { projectId: string; actor: string; now: Date; reason?: string },
): Promise<void> {
  const out = await returnsOutstanding(tx, input.projectId);
  if (nothingOut(out.amount)) return;
  if (!input.reason) throw new ApiError('payment.returns_outstanding', 409, { amount: out.amount });
  await audit.record(tx, {
    action: 'payment.returns_outstanding_accepted',
    entityType: 'project',
    entityId: input.projectId,
    new: { projectId: input.projectId, amount: out.amount, applications: out.applications },
    reason: input.reason,
  });
  await syncReturnAlert(tx, alerts, { ...input, open: true });
}
