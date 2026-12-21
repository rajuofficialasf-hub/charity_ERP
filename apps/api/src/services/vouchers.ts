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
import { type EvidenceStages, evidenceShape } from '../applications/evidence.js';
import { isUniqueViolation } from '../core/db-errors.js';
import type { Replayable } from './uploads.js';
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
 * On a self-reliance application a voucher is part of the purchase evidence: taken after the
 * payment and before the verification, which verifies and locks the evidence as a whole, and the
 * client id makes a voucher sent again from the phone the same voucher.
 */
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly clock: Clock,
    private readonly evidence: EvidenceStages,
  ) {}

  async submit(
    viewer: ProjectViewer,
    projectId: string,
    body: VoucherSubmit,
  ): Promise<Replayable<VoucherView>> {
    const earlier = await this.earlier(viewer, body);
    if (earlier) return { value: earlier, replay: true };
    try {
      return { value: await this.write(viewer, projectId, body), replay: false };
    } catch (error) {
      // the same voucher sent twice at once: the second answers the first
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.earlier(viewer, body);
      if (!raced) throw error;
      return { value: raced, replay: true };
    }
  }

  /**
   * The voucher an earlier request with this client id wrote, when it is this caller's voucher of
   * this application; a client id used for anything else is refused.
   */
  private async earlier(viewer: ProjectViewer, body: VoucherSubmit): Promise<VoucherView | null> {
    if (!body.clientUuid) return null;
    const voucher = await this.prisma.voucher.findUnique({
      where: { clientUuid: body.clientUuid },
      select: { id: true, applicationId: true, submittedBy: true },
    });
    if (!voucher) return null;
    if (
      voucher.applicationId !== body.applicationId ||
      voucher.submittedBy !== viewer.principal.userId
    )
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    return this.read(this.prisma, voucher.id);
  }

  private async write(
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
      // a self-reliance purchase takes its vouchers between the payment and the completion, a
      // tube well from its first advance until its verification
      const evidence = await this.evidence.assertOpen(tx, body.applicationId);
      const id = uuidv7();
      await tx.voucher.create({
        data: {
          id,
          projectId,
          applicationId: body.applicationId,
          kind: body.kind,
          amount: body.amount,
          clientUuid: body.clientUuid ?? null,
          submittedBy: actor,
          // the clock the decisions on it are written with, so what came after a return reads as later
          createdAt: this.clock.now(),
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
        ...(body.clientUuid ? { clientUuid: body.clientUuid } : {}),
      });
      if (evidence) await this.evidence.advance(tx, viewer.principal, body.applicationId);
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
          project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
        },
      });
      if (!voucher) throw new ApiError('permission.not_found', 404);
      // the vouchers of a purchase and of a tube well are decided on the application
      if (evidenceShape(voucher.project.workflowDefinition.key))
        throw new ApiError('evidence.verify_on_application', 409);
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

  private async read(db: Tx | PrismaService, id: string): Promise<VoucherView> {
    return voucherView(await db.voucher.findUniqueOrThrow({ where: { id }, select: VOUCHER }));
  }
}
