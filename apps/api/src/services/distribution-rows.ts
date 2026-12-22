import { uuidv7 } from '@css/shared';
import {
  type DistributionOutcome,
  type DistributionRowBody,
  OUTCOME_RULES,
  PACKAGE_ITEM,
  packageItems,
  photosNeeded,
  rowItemsMatchPackage,
  rowItemsSchema,
  unitsOutcome,
} from '@css/shared/distribution';
import { budgetsPerUnit } from '@css/shared/projects';
import { isBlockedVolunteer } from '../applications/callers.js';
import type { AccessService } from '../access/service.js';
import type { Scope } from '../access/scope.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { dhakaDate } from '../core/dhaka-day.js';
import { isUniqueViolationOf } from '../core/db-errors.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import type { AlertsService } from './alerts.js';
import {
  type DistributionCompletion,
  groupActivityFor,
  projectPhotoRule,
} from './distribution-photos.js';
import { lockApplication } from './help-history.js';
import { lockStock, packagesInHand } from './stock-account.js';

/** The stage a row reaches when the package leaves the volunteer's hands, wholly or in part. */
const DISTRIBUTED = 'distributed';
/** The component whose settings hold the project's package list. */
const DISPATCH_COMPONENT = 'dispatch_receive';

const ROW = {
  activityId: true,
  items: true,
  laterDate: true,
  reportedStatus: true,
  reportState: true,
  groupActivityId: true,
  photoCount: true,
  units: true,
  activity: {
    select: {
      outcome: true,
      doneOn: true,
      application: { select: { id: true, status: true, stage: true, outcome: true } },
    },
  },
} satisfies Prisma.DistributionSelect;
type Row = Prisma.DistributionGetPayload<{ select: typeof ROW }>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** One distribution row as the phone and the office read it, with the application it moved. */
function view(row: Row) {
  const application = row.activity.application!;
  return {
    id: row.activityId,
    applicationId: application.id,
    outcome: row.activity.outcome!,
    on: day(row.activity.doneOn)!,
    laterDate: day(row.laterDate),
    items: row.items === null ? null : rowItemsSchema.parse(row.items),
    reportedStatus: row.reportedStatus,
    reportState: row.reportState,
    photoCount: row.photoCount,
    // the saplings the row gave or damaged, on work counted in units
    units: row.units,
    // the day's activity the group photo is uploaded to, where the project's rule asks one
    groupActivityId: row.groupActivityId,
    application: {
      status: application.status,
      stage: application.stage,
      outcome: application.outcome,
    },
  };
}
export type DistributionRowView = ReturnType<typeof view>;

export async function readRow(db: Tx, activityId: string): Promise<DistributionRowView> {
  return view(await db.distribution.findUniqueOrThrow({ where: { activityId }, select: ROW }));
}

/** The units already given to each of these applications, by its rows that handed some over. */
export async function unitsGiven(
  db: Tx | PrismaService,
  applicationIds: readonly string[],
): Promise<Map<string, number>> {
  if (!applicationIds.length) return new Map();
  const rows = await db.$queryRaw<{ application_id: string; given: number }[]>`
    SELECT t.application_id, sum(m.quantity)::int AS given
      FROM stock_movements m
      JOIN activities t ON t.id = m.activity_id
     WHERE m.kind = 'distributed' AND t.application_id = ANY(${[...applicationIds]}::uuid[])
     GROUP BY t.application_id`;
  return new Map(rows.map((r) => [r.application_id, r.given]));
}

/** The caller as a distribution write reads it: who they are and the scope of their right. */
export interface RowWriter {
  principal: Principal;
  scope: Scope;
}

/**
 * Today's distribution, one application at a time: the volunteer whose application it is, or an
 * official of the area for them, writes the day's outcome. A row that hands the package over
 * moves the application to the distributed stage and counts one package out of the volunteer's
 * hands, once, even when a partial package is completed later; damaged goods count as damaged
 * with their reason and alert the Monitoring Team; a shortage sends the application back to the
 * waitlist; a reported death or relocation waits for an official. On work counted in units (tree
 * planting) a row gives a number: every such row counts out that many, and the application is
 * handed over once its rows reach the number approved; fewer leave it waiting for the rest. The
 * cost reaches the budget only
 * when the photos arrive, so no row writes to the ledger. Each row is accepted once by the phone's
 * id: the same row again answers what the first one wrote.
 */
export class DistributionRowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly alerts: AlertsService,
    private readonly events: ProjectEvents,
    private readonly clock: Clock,
    private readonly completion?: DistributionCompletion,
  ) {}

  async record(
    writer: RowWriter,
    applicationId: string,
    body: DistributionRowBody,
  ): Promise<{ replay: boolean; row: DistributionRowView }> {
    try {
      const outcome = await this.prisma.$transaction((tx) =>
        this.write(tx, writer, applicationId, body),
      );
      return { replay: outcome.replay, row: await readRow(this.prisma, outcome.id) };
    } catch (error) {
      // two sends of the same row crossed: the one that lost answers what the other wrote
      if (!isUniqueViolationOf(error, 'activities_client_uuid_key')) throw error;
      const id = await this.prisma.$transaction((tx) =>
        this.replayOf(tx, writer.principal.userId, applicationId, body.clientUuid),
      );
      if (!id) throw error;
      return { replay: true, row: await readRow(this.prisma, id) };
    }
  }

  /** The row the phone's id already wrote for this caller and application; another's is refused. */
  private async replayOf(
    tx: Tx,
    actor: string,
    applicationId: string,
    clientUuid: string,
  ): Promise<string | null> {
    const earlier = await tx.activity.findUnique({
      where: { clientUuid },
      select: { id: true, applicationId: true, createdBy: true, type: true },
    });
    if (!earlier) return null;
    if (
      earlier.type !== 'distribution' ||
      earlier.applicationId !== applicationId ||
      earlier.createdBy !== actor
    )
      throw new ApiError('distribution.row_taken', 409);
    return earlier.id;
  }

  private async write(
    tx: Tx,
    writer: RowWriter,
    applicationId: string,
    body: DistributionRowBody,
  ): Promise<{ replay: boolean; id: string }> {
    const { principal, scope } = writer;
    const actor = principal.userId;
    // a blocked volunteer reaches no application, and the scope decides for everyone else; a
    // caller the application is hidden from learns nothing of its rows, a phone's id included
    if (principal.kind === 'volunteer' && (await isBlockedVolunteer(tx, actor)))
      throw new ApiError('permission.not_found', 404);
    if (!(await this.access.reaches(scope, { applicationId }, tx)))
      throw new ApiError('permission.not_found', 404);
    const replayed = await this.replayOf(tx, actor, applicationId, body.clientUuid);
    if (replayed) return { replay: true, id: replayed };

    await lockApplication(tx, applicationId);
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        projectId: true,
        regionLocationId: true,
        unionId: true,
        status: true,
        stage: true,
        outcome: true,
        ownerVolunteerId: true,
        approvedUnits: true,
        ownerVolunteer: { select: { userId: true } },
        project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
      },
    });
    const perUnit = budgetsPerUnit(application.project.workflowDefinition.key);
    await this.assertWaiting(tx, applicationId, application, body, perUnit);
    await this.assertDistributing(tx, application.projectId);

    const given = perUnit ? ((await unitsGiven(tx, [applicationId])).get(applicationId) ?? 0) : 0;
    const outcome = outcomeOf(body, perUnit, (application.approvedUnits ?? 0) - given);
    const rule = OUTCOME_RULES[outcome];
    if (body.on > dhakaDate(this.clock.now()))
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'on', code: 'validation.date_future' },
      ]);
    if (rule.items && !perUnit) await this.assertPackageItems(tx, application.projectId, body);
    const firstHandover = rule.handsOver && application.stage !== DISTRIBUTED;
    // a row that takes a package out of the volunteer's hands waits for a confirmed dispatch,
    // and for a package still in those hands
    if (rule.handsOver || rule.damages)
      await this.engine.checkStage(tx, principal, applicationId, DISTRIBUTED);
    else if (application.project.status !== 'active')
      throw new ApiError('workflow.guard.project_active', 409);
    // a number moves on every row that gives or damages it, a package once
    const moves = perUnit ? rule.handsOver : firstHandover;
    const quantity = perUnit ? body.units! : 1;
    if (moves || rule.damages)
      await this.assertInHand(tx, application.projectId, application.ownerVolunteerId, quantity);

    // the owner volunteer's user, whose day a row belongs to even when an official writes it
    const owner = application.ownerVolunteer?.userId ?? null;
    const now = this.clock.now();
    const id = uuidv7();
    // a row written on its own day keeps its time; an earlier day's row is placed at noon there
    const doneAt = body.on === dhakaDate(now) ? now : new Date(`${body.on}T12:00:00+06:00`);
    await tx.activity.create({
      data: {
        id,
        projectId: application.projectId,
        applicationId,
        type: 'distribution',
        outcome,
        doneBy: actor,
        doneAt,
        comment: body.reason ?? null,
        clientUuid: body.clientUuid,
        createdBy: actor,
        updatedBy: actor,
      },
    });
    // a handed-over package under a rule that asks the day's group photo joins that day's activity
    const groupActivityId =
      rule.handsOver &&
      photosNeeded(await projectPhotoRule(tx, application.projectId), outcome).group
        ? await groupActivityFor(tx, {
            projectId: application.projectId,
            volunteerUserId: owner ?? actor,
            on: body.on,
            actor,
          })
        : null;
    await tx.distribution.create({
      data: {
        activityId: id,
        groupActivityId,
        photoCount: body.photoCount,
        units: perUnit ? body.units! : null,
        items: body.items ?? undefined,
        laterDate: body.laterDate ? new Date(`${body.laterDate}T00:00:00Z`) : null,
        reportedStatus: body.status ?? null,
        reportState: body.status ? 'pending' : null,
        createdBy: actor,
        updatedBy: actor,
      },
    });

    const volunteerId = application.ownerVolunteerId;
    const movement = (kind: 'distributed' | 'damaged', reason?: string) => ({
      id: uuidv7(),
      projectId: application.projectId,
      volunteerId: volunteerId!,
      item: PACKAGE_ITEM,
      kind,
      quantity,
      reason: reason ?? null,
      activityId: id,
      createdBy: actor,
    });
    // a package counts once, however many rows complete it
    if (moves) await tx.stockMovement.create({ data: movement('distributed') });
    if (rule.damages) await tx.stockMovement.create({ data: movement('damaged', body.reason) });

    // the official who wrote the row for the volunteer is named beside them
    const onBehalfOfUserId = owner && owner !== actor ? owner : null;

    if (body.outcome === 'shortage') {
      await this.engine.move(
        tx,
        principal,
        applicationId,
        { from: ['implementation'], to: 'waitlisted', texts: 'reason', name: 'shortage' },
        { reason: body.reason },
        { beforeApply: async () => ({ outcome: 'shortage' }), onBehalfOfUserId },
      );
    } else {
      const stage = rule.handsOver ? DISTRIBUTED : application.stage;
      // saplings lost after a part was given leave the application waiting for the rest
      const kept =
        perUnit && rule.damages && application.outcome === 'partial' ? 'partial' : outcome;
      await tx.application.update({
        where: { id: applicationId },
        data: { stage, outcome: kept, updatedBy: actor, updatedAt: now },
      });
      await this.audit.record(tx, {
        action: firstHandover ? 'stage.distributed' : `outcome.${outcome}`,
        entityType: 'application',
        entityId: applicationId,
        old: { stage: application.stage, outcome: application.outcome },
        new: {
          stage,
          outcome: kept,
          activityId: id,
          on: body.on,
          ...(perUnit ? { units: body.units } : {}),
        },
        reason: body.reason ?? null,
        actorUserId: actor,
        onBehalfOfUserId,
      });
    }
    // a reported death or relocation waits for an official to decide it
    if (body.status)
      await this.events.distributionReport(tx, id, application.projectId, applicationId, actor);
    if (rule.damages)
      await this.alerts.raise(tx, {
        kind: 'damaged_goods',
        projectId: application.projectId,
        subject: { type: 'activity', id },
        locationId: await this.alerts.areaOf(tx, application),
        // the photos follow the row from the phone's queue
        details: { applicationId, photosIn: false },
        actorId: actor,
      });
    // a package given in full completes the application once its photos are in, which the day's
    // group photo may already be
    if (outcome === 'distributed') await this.completion?.complete(tx, principal, [applicationId]);
    return { replay: false, id };
  }

  /**
   * The application waits for its package: it is in implementation, no report of a death or
   * relocation is open on it, and its package has not been given. A partial package takes only
   * the rows that hand over the rest.
   */
  private async assertWaiting(
    tx: Tx,
    applicationId: string,
    application: { status: string; outcome: string | null },
    body: DistributionRowBody,
    perUnit: boolean,
  ): Promise<void> {
    if (application.status !== 'implementation')
      throw new ApiError('distribution.not_waiting', 409);
    const pending = await tx.distribution.count({
      where: { reportState: 'pending', activity: { applicationId } },
    });
    if (pending) throw new ApiError('distribution.report_pending', 409);
    if (application.outcome === 'distributed') throw new ApiError('distribution.not_waiting', 409);
    // a partly given package waits only for the rest; saplings partly given may also be lost
    // in the volunteer's hands before the rest is given
    const rule = OUTCOME_RULES[body.outcome];
    if (application.outcome === 'partial' && !rule.handsOver && !(perUnit && rule.damages))
      throw new ApiError('distribution.not_waiting', 409);
    // an application counts damaged goods once, a later loss is the office's to look into;
    // saplings are counted, so each day's loss is recorded with its number
    if (rule.damages && !perUnit) {
      const damaged = await tx.activity.count({
        where: { applicationId, type: 'distribution', outcome: body.outcome },
      });
      if (damaged) throw new ApiError('distribution.damaged_once', 409);
    }
  }

  /**
   * The volunteer still holds a package, or as many units as the row moves: what they received,
   * less what they gave out and what was damaged in their hands. Packages lost on the way never
   * reached them. The volunteer's rows wait for each other, so two rows never take the last
   * package together.
   */
  private async assertInHand(
    tx: Tx,
    projectId: string,
    volunteerId: string | null,
    needed: number,
  ): Promise<void> {
    if (volunteerId) {
      await lockStock(tx, projectId, volunteerId);
      if ((await packagesInHand(tx, projectId, volunteerId)) >= needed) return;
    }
    throw new ApiError('distribution.no_package_in_hand', 409);
  }

  /**
   * Rows belong to a project that sends packages to its volunteers; on any other project an
   * application in implementation has no day of distribution, whatever the outcome.
   */
  private async assertDistributing(tx: Tx, projectId: string): Promise<void> {
    const component = await tx.projectComponent.findUnique({
      where: { projectId_componentKey: { projectId, componentKey: DISPATCH_COMPONENT } },
      select: { enabled: true },
    });
    if (!component?.enabled) throw new ApiError('stock.not_dispatching', 409);
  }

  /** A partial row names each item of the project's package once, and nothing else. */
  private async assertPackageItems(
    tx: Tx,
    projectId: string,
    body: DistributionRowBody,
  ): Promise<void> {
    const component = await tx.projectComponent.findUnique({
      where: { projectId_componentKey: { projectId, componentKey: DISPATCH_COMPONENT } },
      select: { settings: true },
    });
    if (!rowItemsMatchPackage(body.items ?? [], packageItems(component?.settings)))
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'items', code: 'validation.package_items_mismatch' },
      ]);
  }
}

const refuse = (path: string, code: string) =>
  new ApiError('validation.failed', 422, undefined, [{ path, code }]);

/**
 * The outcome a row records. Elsewhere it is the one sent, and a number is refused. On work
 * counted in units a row that gives or damages asks its number and names no package items, and
 * a row that gives is partial while it gives fewer than the application still waits for; more
 * than that is refused.
 */
function outcomeOf(body: DistributionRowBody, perUnit: boolean, left: number): DistributionOutcome {
  if (!perUnit) {
    if (body.units !== undefined) throw refuse('units', 'validation.unknown_parameter');
    return body.outcome;
  }
  if (body.items !== undefined) throw refuse('items', 'validation.unknown_parameter');
  const rule = OUTCOME_RULES[body.outcome];
  if (!rule.handsOver && !rule.damages) {
    if (body.units !== undefined) throw refuse('units', 'validation.unknown_parameter');
    return body.outcome;
  }
  if (body.units === undefined) throw refuse('units', 'validation.required');
  if (!rule.handsOver) return body.outcome;
  if (body.units > left) throw refuse('units', 'validation.units_over_left');
  return unitsOutcome(body.units, left);
}
