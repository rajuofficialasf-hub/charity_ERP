import {
  ADVANCE_VOUCHER_WORKFLOW,
  type AdvanceSettlement,
  type NotInstalledBody,
  settleAdvances,
} from '@css/shared/expenses';
import { toPaisa } from '@css/shared/projects';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { post } from '../services/budget-ledger.js';
import { lockApplication } from '../services/help-history.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { assertReachesApplication } from './callers.js';
import type { ApplicationEvidence, EvidenceService } from './evidence.js';

/** The permission of the final approval, which closes work that stopped. */
const APPROVE_PERMISSION = 'application.approve';
/** The refusal of the guard that asks the advances to cover the verified vouchers. */
const SHORT_GUARD = 'workflow.guard.advance_covers_expense';

const NOT_INSTALLED = {
  name: 'not_installed',
  from: ['implementation'],
  to: 'closed',
  texts: 'reason',
} as const;

/** How the advances of an application stand to its verified vouchers; one sent back counts in neither. */
export async function readSettlement(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<AdvanceSettlement> {
  const [advances, vouchers] = await Promise.all([
    db.payment.findMany({
      where: { applicationId, type: 'advance' },
      select: { amount: true },
    }),
    db.voucher.findMany({
      where: { applicationId, status: 'verified' },
      select: { amount: true },
    }),
  ]);
  return settleAdvances(
    advances.map((a) => a.amount.toFixed(2)),
    vouchers.map((v) => v.amount.toFixed(2)),
  );
}

/** Whether the advances sent cover the verified vouchers. */
export const advancesCover = async (db: Tx, applicationId: string): Promise<boolean> =>
  toPaisa((await readSettlement(db, applicationId)).short) === 0n;

/** Whether no voucher of the application waits for a decision: each is verified or sent back. */
export const vouchersDecided = async (db: Tx, applicationId: string): Promise<boolean> =>
  (await db.voucher.count({ where: { applicationId, status: 'submitted' } })) === 0;

const short = (settlement: AdvanceSettlement) =>
  new ApiError('payment.advance_short', 409, { amount: settlement.short });

/**
 * Runs a move whose guards ask that the advances cover the vouchers; when they do not, the
 * refusal names the amount still to send and record.
 */
export async function namingShort<T>(
  tx: Tx,
  applicationId: string,
  move: () => Promise<T>,
): Promise<T> {
  try {
    return await move();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== SHORT_GUARD) throw error;
    throw short(await readSettlement(tx, applicationId));
  }
}

/**
 * Settles the advances of an application, whose row the caller holds: the verified vouchers are
 * booked as the actual expense and the advances less that amount as returned, each advance is
 * marked settled, and the audit log keeps the figures. Refused while the vouchers pass the
 * advances, so the advances always come to what was spent plus what returns. The caller makes the
 * move that ends the work in the same transaction, so an application is settled once.
 */
export async function settle(
  tx: Tx,
  audit: AuditWriter,
  application: { id: string; projectId: string },
  actor: string,
  now: Date,
): Promise<AdvanceSettlement> {
  const settlement = await readSettlement(tx, application.id);
  if (toPaisa(settlement.short) > 0n) throw short(settlement);
  const rows = [
    { bucket: 'actual_expense' as const, amount: settlement.actualExpense },
    { bucket: 'returned' as const, amount: settlement.returned },
  ].filter((r) => toPaisa(r.amount) > 0n);
  await post(
    tx,
    rows.map((r) => ({
      projectId: application.projectId,
      applicationId: application.id,
      bucket: r.bucket,
      amount: r.amount,
      referenceType: 'application' as const,
      referenceId: application.id,
    })),
    actor,
  );
  await tx.payment.updateMany({
    where: { applicationId: application.id, type: 'advance', reconciledAt: null },
    data: { reconciledAt: now, updatedBy: actor },
  });
  await audit.record(tx, {
    action: 'advance.settled',
    entityType: 'application',
    entityId: application.id,
    new: {
      advances: settlement.advances,
      verified: settlement.verified,
      actualExpense: settlement.actualExpense,
      returned: settlement.returned,
    },
  });
  return settlement;
}

/**
 * The close of work paid ahead that stopped (docs/BUSINESS_RULES.md, "Safe water"): whoever gives
 * the project's final approval closes the application as not installed, with a reason, once no
 * voucher waits for a decision. The template's own move checks that and closes it; its advances
 * are settled in the same step, the verified vouchers as spent and the rest as to return.
 */
export class NotInstalledService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly evidence: EvidenceService,
  ) {}

  async close(
    principal: Principal,
    applicationId: string,
    ifMatch: string | undefined,
    body: NotInstalledBody,
  ): Promise<ApplicationEvidence> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await assertReachesApplication(
      this.access,
      principal,
      access,
      APPROVE_PERMISSION,
      applicationId,
    );
    await this.prisma.$transaction(async (tx) => {
      // the person first, then the application, as every writer of a person's applications locks
      await lockApplication(tx, applicationId);
      const application = await tx.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: {
          id: true,
          projectId: true,
          updatedAt: true,
          project: { select: { workflowDefinition: { select: { key: true } } } },
        },
      });
      if (application.project.workflowDefinition.key !== ADVANCE_VOUCHER_WORKFLOW)
        throw new ApiError('workflow.transition_not_allowed', 409);
      if (!(await this.engine.mayApprove(tx, principal, applicationId))) {
        this.access.denied(actor, APPROVE_PERMISSION, 'application');
        throw new ApiError('permission.denied', 403);
      }
      assertIfMatch(ifMatch, application.updatedAt);
      await namingShort(tx, applicationId, () =>
        this.engine.move(
          tx,
          principal,
          applicationId,
          NOT_INSTALLED,
          { reason: body.reason },
          {
            beforeApply: async (db, _application, movedAt) => {
              await settle(db, this.audit, application, actor, movedAt);
              return {};
            },
          },
        ),
      );
    });
    return this.evidence.read(principal, applicationId);
  }
}
