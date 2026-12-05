import { uuidv7 } from '@css/shared';
import type { VoucherSubmit } from '@css/shared/expenses';
import { toPaisa } from '@css/shared/projects';
import { applicationWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Clock } from '../core/clock.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { HOLDING_STATES, post } from './budget-ledger.js';
import type { ProjectViewer } from './projects.js';

export const VOUCHER = {
  id: true,
  projectId: true,
  applicationId: true,
  kind: true,
  amount: true,
  status: true,
  verifiedAt: true,
  createdAt: true,
  submittedByRef: { select: { displayName: true } },
} satisfies Prisma.VoucherSelect;
type VoucherRow = Prisma.VoucherGetPayload<{ select: typeof VOUCHER }>;

export function voucherView(v: VoucherRow) {
  return {
    id: v.id,
    projectId: v.projectId,
    applicationId: v.applicationId,
    kind: v.kind,
    amount: v.amount.toFixed(2),
    status: v.status,
    submittedByName: v.submittedByRef.displayName,
    verifiedAt: v.verifiedAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
  };
}
export type VoucherView = ReturnType<typeof voucherView>;

/**
 * The vouchers of a project's applications (docs/BUSINESS_RULES.md, the vouchers): submitted on an
 * application the caller reaches (a volunteer's own) while the project runs, and verified once by
 * an official who did not submit it, which locks it. Voucher Submitted and Voucher Verified follow,
 * so the vouchers of the later project types land in the account without a change to the ledger.
 */
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly clock: Clock,
  ) {}

  async submit(
    viewer: ProjectViewer,
    projectId: string,
    body: VoucherSubmit,
  ): Promise<VoucherView> {
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const application = await tx.application.findFirst({
        where: { AND: [applicationWhere(viewer.scope), { id: body.applicationId, projectId }] },
        select: { status: true, project: { select: { status: true } } },
      });
      if (!application) throw new ApiError('permission.not_found', 404);
      if (application.project.status !== 'active')
        throw new ApiError('workflow.guard.project_active', 409);
      // a voucher evidences the spending on an application that holds its approval
      if (!HOLDING_STATES.includes(application.status))
        throw new ApiError('voucher.application_not_approved', 409);
      const id = uuidv7();
      await tx.voucher.create({
        data: {
          id,
          projectId,
          applicationId: body.applicationId,
          kind: body.kind,
          amount: body.amount,
          submittedBy: actor,
          createdBy: actor,
          updatedBy: actor,
        },
      });
      await this.bucket(
        tx,
        'voucher_submitted',
        projectId,
        body.applicationId,
        body.amount,
        id,
        actor,
      );
      await this.audit.record(tx, {
        action: 'voucher.submit',
        entityType: 'voucher',
        entityId: id,
        new: { applicationId: body.applicationId, kind: body.kind, amount: body.amount },
      });
      return this.read(tx, id);
    });
  }

  /** Verifies a voucher the caller reaches and did not submit, once, and locks it. */
  async verify(viewer: ProjectViewer, voucherId: string): Promise<VoucherView> {
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${voucherId}::uuid FOR UPDATE`;
      const voucher = await tx.voucher.findFirst({
        where: { id: voucherId, application: applicationWhere(viewer.scope) },
        select: {
          projectId: true,
          applicationId: true,
          amount: true,
          status: true,
          submittedBy: true,
          project: { select: { status: true } },
        },
      });
      if (!voucher) throw new ApiError('permission.not_found', 404);
      if (voucher.project.status !== 'active')
        throw new ApiError('workflow.guard.project_active', 409);
      if (voucher.submittedBy === actor) {
        this.access.denied(actor, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('voucher.own_voucher', 403);
      }
      if (voucher.status !== 'submitted') throw new ApiError('voucher.already_verified', 409);
      const now = this.clock.now();
      await tx.voucher.update({
        where: { id: voucherId },
        data: {
          status: 'verified',
          verifiedBy: actor,
          verifiedAt: now,
          lockedAt: now,
          updatedBy: actor,
        },
      });
      const amount = voucher.amount.toFixed(2);
      await this.bucket(
        tx,
        'voucher_verified',
        voucher.projectId,
        voucher.applicationId,
        amount,
        voucherId,
        actor,
      );
      await this.audit.record(tx, {
        action: 'voucher.verify',
        entityType: 'voucher',
        entityId: voucherId,
        old: { status: 'submitted' },
        new: { status: 'verified', amount },
      });
      return this.read(tx, voucherId);
    });
  }

  /** A voucher's row in its bucket; a voucher of no amount writes none. */
  private async bucket(
    tx: Tx,
    bucket: 'voucher_submitted' | 'voucher_verified',
    projectId: string,
    applicationId: string | null,
    amount: string,
    voucherId: string,
    actor: string,
  ): Promise<void> {
    if (toPaisa(amount) === 0n) return;
    await post(
      tx,
      [
        {
          projectId,
          applicationId,
          bucket,
          amount,
          referenceType: 'voucher',
          referenceId: voucherId,
        },
      ],
      actor,
    );
  }

  private async read(db: Tx, id: string): Promise<VoucherView> {
    return voucherView(await db.voucher.findUniqueOrThrow({ where: { id }, select: VOUCHER }));
  }
}
