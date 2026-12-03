import type { StatusReportDecision } from '@css/shared/distribution';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Clock } from '../core/clock.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { type DistributionRowView, readRow, type RowWriter } from './distribution-rows.js';
import { lockPeople } from './help-history.js';

/** The profile's status a person has until a report changes it. */
const ACTIVE = 'active';

/**
 * An official's decision on the death or relocation a volunteer reported on the distribution day.
 * Confirming it changes the profile's status and closes the application as not distributed, at no
 * cost; turning it down leaves the application waiting for its package; a confirmed report can be
 * set back, which gives the profile its earlier status. Each decision carries its reason and is
 * audited, and the report keeps the last one.
 */
export class StatusReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly clock: Clock,
  ) {}

  async decide(
    writer: RowWriter,
    applicationId: string,
    decision: StatusReportDecision,
    reason: string,
  ): Promise<DistributionRowView> {
    const id = await this.prisma.$transaction(async (tx) => {
      if (!(await this.access.reaches(writer.scope, { applicationId }, tx)))
        throw new ApiError('permission.not_found', 404);
      const [person] = await tx.$queryRaw<{ beneficiary_id: string | null }[]>`
        SELECT beneficiary_id FROM applications WHERE id = ${applicationId}::uuid`;
      if (person?.beneficiary_id) await lockPeople(tx, [person.beneficiary_id]);
      await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      // the application's latest report is the one decided
      const report = await tx.distribution.findFirst({
        where: { reportedStatus: { not: null }, activity: { applicationId } },
        orderBy: { createdAt: 'desc' },
        select: { activityId: true, reportedStatus: true, reportState: true },
      });
      const wanted = decision === 'revert' ? 'confirmed' : 'pending';
      if (!report || report.reportState !== wanted)
        throw new ApiError('distribution.report_not_pending', 409);
      const beneficiaryId = person?.beneficiary_id ?? null;
      let reportState: 'confirmed' | 'declined' | 'reverted';
      switch (decision) {
        case 'confirm':
          await this.confirm(
            tx,
            writer,
            applicationId,
            beneficiaryId,
            report.reportedStatus!,
            reason,
          );
          reportState = 'confirmed';
          break;
        case 'decline':
          await this.decline(tx, writer, applicationId, reason);
          reportState = 'declined';
          break;
        case 'revert':
          await this.revert(tx, writer, applicationId, beneficiaryId, reason);
          reportState = 'reverted';
          break;
      }
      await tx.distribution.update({
        where: { activityId: report.activityId },
        data: {
          reportState,
          decidedBy: writer.principal.userId,
          decidedAt: this.clock.now(),
          decisionReason: reason,
          updatedBy: writer.principal.userId,
        },
      });
      return report.activityId;
    });
    return readRow(this.prisma, id);
  }

  /** The application closes as not distributed and the profile takes the reported status. */
  private async confirm(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    beneficiaryId: string | null,
    status: string,
    reason: string,
  ): Promise<void> {
    await this.engine.move(
      tx,
      writer.principal,
      applicationId,
      { from: ['implementation'], to: 'closed', texts: 'reason', name: 'status_confirmed' },
      { reason },
    );
    if (beneficiaryId)
      await this.setStatus(tx, writer, beneficiaryId, applicationId, status, reason);
  }

  /** The report was wrong: the application waits for its package again. */
  private async decline(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    reason: string,
  ): Promise<void> {
    const actor = writer.principal.userId;
    await tx.application.update({
      where: { id: applicationId },
      data: { outcome: null, updatedBy: actor, updatedAt: this.clock.now() },
    });
    await this.audit.record(tx, {
      action: 'distribution.report_declined',
      entityType: 'application',
      entityId: applicationId,
      old: { outcome: 'deceased_relocated' },
      new: { outcome: null },
      reason,
      actorUserId: actor,
    });
  }

  /**
   * A confirmed report set back: the profile takes the status it had before the confirmation.
   * The application stays closed; the person's next help comes through a new application.
   */
  private async revert(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    beneficiaryId: string | null,
    reason: string,
  ): Promise<void> {
    await this.audit.record(tx, {
      action: 'distribution.report_reverted',
      entityType: 'application',
      entityId: applicationId,
      reason,
      actorUserId: writer.principal.userId,
    });
    if (!beneficiaryId) return;
    const [confirmed] = await tx.$queryRaw<{ before: string | null }[]>`
      SELECT old->>'status' AS before FROM audit_log
       WHERE entity_type = 'beneficiary' AND entity_id = ${beneficiaryId}::uuid
         AND action = 'beneficiary.status_changed' AND new->>'applicationId' = ${applicationId}
       ORDER BY created_at DESC LIMIT 1`;
    await this.setStatus(
      tx,
      writer,
      beneficiaryId,
      applicationId,
      confirmed?.before ?? ACTIVE,
      reason,
    );
  }

  private async setStatus(
    tx: Tx,
    writer: RowWriter,
    beneficiaryId: string,
    applicationId: string,
    status: string,
    reason: string,
  ): Promise<void> {
    const actor = writer.principal.userId;
    const before = await tx.beneficiary.findUniqueOrThrow({
      where: { id: beneficiaryId },
      select: { status: true },
    });
    await tx.beneficiary.update({
      where: { id: beneficiaryId },
      data: { status, updatedBy: actor },
    });
    await this.audit.record(tx, {
      action: 'beneficiary.status_changed',
      entityType: 'beneficiary',
      entityId: beneficiaryId,
      old: { status: before.status },
      new: { status, applicationId },
      reason,
      actorUserId: actor,
    });
  }
}
