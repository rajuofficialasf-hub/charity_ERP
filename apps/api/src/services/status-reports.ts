import {
  REPORTED_STATUSES,
  type ReportedStatus,
  type StatusReportDecision,
} from '@css/shared/distribution';
import type { EffectiveAccess } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import { reachesApplication } from '../applications/callers.js';
import type { Principal } from '../auth/principal.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Clock } from '../core/clock.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { type DistributionRowView, readRow, type RowWriter } from './distribution-rows.js';
import { lockApplication } from './help-history.js';

/** The profile's status a person has until a report changes it. */
const ACTIVE = 'active';
/** The permission that decides a reported death or relocation. */
const DECIDE_PERMISSION = 'beneficiary.status.confirm';
/** The permission that reads an application. */
const READ_PERMISSION = 'application.view';
/** The work on a distribution day that makes a report the reader's business. */
const WORK_PERMISSION = 'distribution.update';

/** The latest death or relocation reported on an application, as the office reads it. */
export interface DistributionReportView {
  reportedStatus: ReportedStatus;
  state: 'pending' | 'confirmed' | 'declined' | 'reverted';
  /** The reason the volunteer gave with the report. */
  reason: string | null;
  reportedOn: string;
  reportedBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
  /**
   * The person's other application whose confirmed report keeps their status, or null when no
   * other confirmed report stands; its id and number are null for a reader who does not reach it.
   */
  statusKeptBy: { applicationId: string | null; appNo: string | null } | null;
}

/** A confirmed report of the person on another application, which keeps the status it gave. */
interface Keeper {
  applicationId: string;
  appNo: string | null;
  reportedStatus: string;
}

/**
 * The latest confirmed report of the same person on another application, the one that keeps the
 * status a report gave them; with `decidedBefore`, only one confirmed before that moment.
 */
async function otherConfirmed(
  db: PrismaService | Tx,
  beneficiaryId: string,
  applicationId: string,
  decidedBefore?: Date | null,
): Promise<Keeper | null> {
  const other = await db.distribution.findFirst({
    where: {
      reportState: 'confirmed',
      activity: { application: { beneficiaryId, id: { not: applicationId } } },
      ...(decidedBefore ? { decidedAt: { lt: decidedBefore } } : {}),
    },
    orderBy: { decidedAt: 'desc' },
    select: {
      reportedStatus: true,
      activity: { select: { application: { select: { id: true, appNo: true } } } },
    },
  });
  const found = other?.activity.application;
  return found
    ? { applicationId: found.id, appNo: found.appNo, reportedStatus: other.reportedStatus! }
    : null;
}

/**
 * The application's latest report for the office's record, with the decisions the caller may
 * take on it now: confirm or turn down a pending report they did not write, set back a confirmed
 * one. Only the officials who work on it read it (those whose distribution work or decision on
 * reports reaches the application) and oversight (the global roles); a volunteer, and an
 * official of another team, read neither.
 */
export async function reportForRecord(
  db: PrismaService,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  applicationId: string,
  official: boolean,
): Promise<{
  distributionReport: DistributionReportView | null;
  reportDecisions: StatusReportDecision[];
}> {
  const none = { distributionReport: null, reportDecisions: [] };
  if (!official) return none;
  const reads =
    principal.globalScope ||
    (await reachesApplication(access, principal, effective, WORK_PERMISSION, applicationId)) ||
    (await reachesApplication(access, principal, effective, DECIDE_PERMISSION, applicationId));
  if (!reads) return none;
  const report = await db.distribution.findFirst({
    where: { reportedStatus: { not: null }, activity: { applicationId } },
    orderBy: { createdAt: 'desc' },
    select: {
      reportedStatus: true,
      reportState: true,
      decidedAt: true,
      decisionReason: true,
      decidedByRef: { select: { displayName: true } },
      activity: {
        select: {
          comment: true,
          doneOn: true,
          createdBy: true,
          doneByRef: { select: { displayName: true } },
          application: { select: { beneficiaryId: true } },
        },
      },
    },
  });
  if (!report) return none;
  const state = report.reportState as DistributionReportView['state'];
  const decides =
    (state === 'pending' || state === 'confirmed') &&
    (await reachesApplication(access, principal, effective, DECIDE_PERMISSION, applicationId));
  // the official who wrote the report for a volunteer leaves its decision to another
  const own = report.activity.createdBy === principal.userId;
  const reportDecisions: StatusReportDecision[] = !decides
    ? []
    : state === 'confirmed'
      ? ['revert']
      : own
        ? []
        : ['confirm', 'decline'];
  const beneficiaryId = report.activity.application?.beneficiaryId;
  const keeper =
    beneficiaryId && (state === 'confirmed' || state === 'reverted')
      ? // a report set back names only a report that already stood when it was set back
        await otherConfirmed(
          db,
          beneficiaryId,
          applicationId,
          state === 'reverted' ? report.decidedAt : null,
        )
      : null;
  let statusKeptBy: DistributionReportView['statusKeptBy'] = null;
  if (keeper) {
    // the number of an application the reader does not reach stays on the server
    const reaches = await reachesApplication(
      access,
      principal,
      effective,
      READ_PERMISSION,
      keeper.applicationId,
    );
    statusKeptBy = reaches
      ? { applicationId: keeper.applicationId, appNo: keeper.appNo }
      : { applicationId: null, appNo: null };
  }
  return {
    distributionReport: {
      reportedStatus: report.reportedStatus as ReportedStatus,
      state,
      reason: report.activity.comment,
      reportedOn: report.activity.doneOn!.toISOString().slice(0, 10),
      reportedBy: report.activity.doneByRef.displayName,
      decidedAt: report.decidedAt?.toISOString() ?? null,
      decidedBy: report.decidedByRef?.displayName ?? null,
      decisionReason: report.decisionReason,
      statusKeptBy,
    },
    reportDecisions,
  };
}

/**
 * An official's decision on the death or relocation a volunteer reported on the distribution day.
 * Confirming it changes the profile's status and closes the application as not distributed, at no
 * cost; turning it down leaves the application waiting for its package; a confirmed report can be
 * set back, which gives the profile its earlier status. An official who wrote the report decides
 * neither way on it. Each decision carries its reason and is audited, and the report keeps the
 * last one.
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
      const beneficiaryId = await lockApplication(tx, applicationId);
      // the application's latest report is the one decided
      const report = await tx.distribution.findFirst({
        where: { reportedStatus: { not: null }, activity: { applicationId } },
        orderBy: { createdAt: 'desc' },
        select: {
          activityId: true,
          reportedStatus: true,
          reportState: true,
          activity: { select: { createdBy: true } },
        },
      });
      const wanted = decision === 'revert' ? 'confirmed' : 'pending';
      if (!report || report.reportState !== wanted)
        throw new ApiError('distribution.report_not_pending', 409);
      // the official who wrote the report for a volunteer leaves its decision to another
      if (decision !== 'revert' && report.activity.createdBy === writer.principal.userId)
        throw new ApiError('distribution.report_own', 403);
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
          await this.decline(tx, writer, applicationId, report.activityId, reason);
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

  /**
   * The application closes as not distributed and the profile takes the reported status. A
   * report the project's close left open finds the application closed already, with the close's
   * outcome, so only the profile changes.
   */
  private async confirm(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    beneficiaryId: string | null,
    status: string,
    reason: string,
  ): Promise<void> {
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { status: true },
    });
    if (application.status === 'implementation')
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

  /**
   * The report was wrong: the application waits for its package again, with the outcome its
   * row before the report gave it (a later day, an absence), or none.
   */
  private async decline(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    reportId: string,
    reason: string,
  ): Promise<void> {
    const actor = writer.principal.userId;
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { status: true, outcome: true },
    });
    // an earlier report, turned down, is no outcome of the application
    const earlier = await tx.activity.findFirst({
      where: {
        applicationId,
        type: 'distribution',
        id: { lt: reportId },
        outcome: { not: 'deceased_relocated' },
      },
      orderBy: { id: 'desc' },
      select: { outcome: true },
    });
    const outcome = earlier?.outcome ?? null;
    // a report left open when the project closed keeps the close's outcome
    if (application.status === 'implementation')
      await tx.application.update({
        where: { id: applicationId },
        data: { outcome, updatedBy: actor, updatedAt: this.clock.now() },
      });
    await this.audit.record(tx, {
      action: 'distribution.report_declined',
      entityType: 'application',
      entityId: applicationId,
      old: { outcome: application.outcome },
      new: { outcome: application.status === 'implementation' ? outcome : application.outcome },
      reason,
      actorUserId: actor,
    });
  }

  /**
   * A confirmed report set back. While another application's confirmed report of the person
   * stands, the profile takes that report's status (a death set back while a relocation stands
   * leaves the person relocated); the last one set back gives the profile the status it had before
   * the first of those confirmations. The application stays closed; the person's next help comes
   * through a new application.
   */
  private async revert(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    beneficiaryId: string | null,
    reason: string,
  ): Promise<void> {
    const keeper = beneficiaryId ? await otherConfirmed(tx, beneficiaryId, applicationId) : null;
    if (beneficiaryId && !keeper) await this.assertStatusFromReports(tx, beneficiaryId);
    await this.audit.record(tx, {
      action: 'distribution.report_reverted',
      entityType: 'application',
      entityId: applicationId,
      reason,
      actorUserId: writer.principal.userId,
    });
    if (!beneficiaryId) return;
    if (keeper) {
      const now = await tx.beneficiary.findUniqueOrThrow({
        where: { id: beneficiaryId },
        select: { status: true },
      });
      if (now.status !== keeper.reportedStatus)
        await this.setStatus(
          tx,
          writer,
          beneficiaryId,
          applicationId,
          keeper.reportedStatus,
          reason,
        );
      return;
    }
    await this.setStatus(
      tx,
      writer,
      beneficiaryId,
      applicationId,
      await this.statusBeforeReports(tx, beneficiaryId),
      reason,
    );
  }

  /**
   * The status the person had before the reports that now stand: walking the status changes back
   * while each one set a reported status, the old status of the earliest of them.
   */
  private async statusBeforeReports(tx: Tx, beneficiaryId: string): Promise<string> {
    const changes = await tx.$queryRaw<{ old: string | null; new: string | null }[]>`
      SELECT old->>'status' AS old, new->>'status' AS new FROM audit_log
       WHERE entity_type = 'beneficiary' AND entity_id = ${beneficiaryId}::uuid
         AND action = 'beneficiary.status_changed'
       ORDER BY created_at DESC, id DESC`;
    const reported: readonly (string | null)[] = REPORTED_STATUSES;
    let before: string | null = null;
    for (const change of changes) {
      if (!reported.includes(change.new)) break;
      before = change.old;
    }
    return before ?? ACTIVE;
  }

  /** A status changed since by something other than a report is not the reports' to set back. */
  private async assertStatusFromReports(tx: Tx, beneficiaryId: string): Promise<void> {
    const now = await tx.beneficiary.findUniqueOrThrow({
      where: { id: beneficiaryId },
      select: { status: true },
    });
    const [latest] = await tx.$queryRaw<{ status: string | null; byReport: boolean }[]>`
      SELECT new->>'status' AS status, new->>'applicationId' IS NOT NULL AS "byReport"
        FROM audit_log
       WHERE entity_type = 'beneficiary' AND entity_id = ${beneficiaryId}::uuid
         AND action = 'beneficiary.status_changed'
       ORDER BY created_at DESC, id DESC LIMIT 1`;
    if (!latest?.byReport || latest.status !== now.status)
      throw new ApiError('distribution.status_changed', 409);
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
