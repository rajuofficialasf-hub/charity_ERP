import { uuidv7 } from '@css/shared';
import {
  type ConstructionUpdateBody,
  houseProgress,
  PROGRESS_OUTCOMES,
  STAGE_STATUSES,
  type StagedWork,
  stagedWork,
  type StepBackBody,
} from '@css/shared/construction';
import { z } from 'zod';
import type { Scope } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolationOf } from '../core/db-errors.js';
import { dhakaDate } from '../core/dhaka-day.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { lockApplication } from '../services/help-history.js';
import type { IssuesService } from '../services/issues.js';
import { APPROVE_PERMISSION, type WorkflowEngine } from '../workflow/engine.js';
import { isBlockedVolunteer, reachesApplication } from './callers.js';
import {
  CONSTRUCTION_ACTIVITY,
  houseState,
  openIssuesOf,
  progressOutcome,
  PROGRESS_PERMISSION,
  stagesOf,
  standingUpdates,
  standsAt,
} from './construction-state.js';
import { HOUSE_VOUCHER_READERS } from './construction-photos.js';
import {
  familyOf,
  houseFamilyMemberSchema,
  houseSuccessionSchema,
  successionsOf,
} from './construction-receiver.js';
import type { EvidenceStages } from './evidence.js';
import { isStagedWork } from './house-workers.js';

/** The updates one read carries, the newest first: a house written every day for ten months. */
const UPDATES_READ = 300;

const at = z.iso.datetime({ offset: true });
const person = z.object({ userId: z.uuid(), name: z.string() });

/** Where a house stands and how it got there (contract `HouseProgress`). */
export const houseProgressSchema = z.object({
  applicationId: z.uuid(),
  status: z.string(),
  /** How the house ended: built, or not built; null while it is at work. */
  outcome: z.string().nullable(),
  /** The stage the house stands at; null once every stage is done. */
  currentStage: z.string().nullable(),
  stages: z.array(
    z.object({
      key: z.string(),
      label: z.object({ bn: z.string(), en: z.string() }),
      status: z.enum(STAGE_STATUSES),
      startedAt: at.nullable(),
      completedAt: at.nullable(),
    }),
  ),
  /** Every update, those taken back included, newest first. */
  updates: z.array(
    z.object({
      id: z.uuid(),
      stage: z.string(),
      outcome: z.enum(PROGRESS_OUTCOMES),
      on: z.iso.date(),
      at,
      /** The writer; a volunteer reads a name only on their own updates. */
      by: person.nullable(),
      comment: z.string().nullable(),
      /** How many photos the writer announced; more than `photoFileIds` while some wait. */
      photoCount: z.number().int(),
      photoFileIds: z.array(z.uuid()),
      withdrawn: z.object({ at, by: person.nullable(), reason: z.string().nullable() }).nullable(),
      /** Whether the reader may take this update back now. */
      mayWithdraw: z.boolean(),
    }),
  ),
  /** Whether the reader may write an update of the house now. */
  mayRecord: z.boolean(),
  /** Whether the reader may move the house back to a finished stage now. */
  mayStepBack: z.boolean(),
  /** What the completion still waits for; every figure empty once the house can be completed. */
  missing: z.object({
    stages: z.number().int(),
    /** The finished stages without a photo on the server. */
    photosOf: z.array(z.string()),
    photosWaiting: z.number().int(),
    openIssues: z.number().int(),
  }),
  /** Whether an earlier stuck update's issue is open, so the next one needs to tell no problem. */
  stuckIssueOpen: z.boolean(),
  /** The vouchers attached to the house, newest first; null for a reader who may not see them. */
  vouchers: z.array(z.object({ fileId: z.uuid(), mime: z.string(), at })).nullable(),
  /** Whether the reader may attach a voucher now. */
  mayAddVoucher: z.boolean(),
  /** Whether the reader may complete the house once nothing is missing. */
  mayComplete: z.boolean(),
  completed: z.object({ at, by: person.nullable() }).nullable(),
  /**
   * The decisions on who receives the house after its owner died or moved away, or that it is not
   * built, the newest first: that one stands.
   */
  successions: z.array(houseSuccessionSchema),
  /** Whether the reader may decide that now: the project's final approver. */
  mayDecideSuccession: z.boolean(),
  /** The owner's family to choose from, for the reader who may decide; empty for anyone else. */
  familyMembers: z.array(houseFamilyMemberSchema),
  /** The version a step back, the completion and a decision carry in `If-Match`. */
  etag: z.string(),
});
export type HouseProgressView = z.infer<typeof houseProgressSchema>;

/** An update the server holds, written now or by an earlier send of the same phone id. */
export interface Accepted {
  replay: boolean;
  updateId: string;
}

/** The caller as a progress call reads it: who they are and the scope of their right. */
export interface ProgressCaller {
  principal: Principal;
  scope: Scope;
}

const HOUSE = {
  projectId: true,
  status: true,
  outcome: true,
  stage: true,
  beneficiaryId: true,
  updatedAt: true,
  approvedAt: true,
  completedAt: true,
  completedByRef: { select: { id: true, displayName: true } },
  project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
} as const satisfies Prisma.ApplicationSelect;
type House = Prisma.ApplicationGetPayload<{ select: typeof HOUSE }>;

const PERSON = { select: { id: true, displayName: true } } as const;

const notFound = () => new ApiError('permission.not_found', 404);

/**
 * The daily progress of a house (docs/BUSINESS_RULES.md, "House construction") and of a tube well
 * ("Safe water"): the paid volunteer of a house, the own volunteer of a tube well, or an RPM or a
 * Project Executive of its area, writes the state of the stage the work stands at, going on, done
 * or stuck. A finished stage opens the next one; a stuck one
 * raises an issue of the house in the same step, once while that issue is open. The writer of the
 * latest update takes it back on its own day; afterwards an official moves the house back with a
 * reason. No update leaves the history, and where the house stands is always read from those that
 * still count. Each update is accepted once by the phone's id.
 */
export class ConstructionProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly issues: IssuesService,
    private readonly evidence: EvidenceStages,
  ) {}

  /** The stages of a house with its updates, for whoever may open the application. */
  async read(caller: ProgressCaller, applicationId: string): Promise<HouseProgressView> {
    const house = await this.reached(this.prisma, caller, applicationId);
    return this.view(caller.principal, applicationId, house);
  }

  async record(
    caller: ProgressCaller,
    applicationId: string,
    body: ConstructionUpdateBody,
  ): Promise<{ replay: boolean; house: HouseProgressView }> {
    const { replay } = await this.accept(caller, applicationId, body);
    return { replay, house: await this.readBack(caller.principal, applicationId) };
  }

  /** Writes the update and answers its activity, as the phone's batch needs it. */
  async accept(
    caller: ProgressCaller,
    applicationId: string,
    body: ConstructionUpdateBody,
  ): Promise<Accepted> {
    try {
      return await this.prisma.$transaction((tx) => this.write(tx, caller, applicationId, body));
    } catch (error) {
      // two sends of the same update crossed: the one that lost answers what the other wrote
      if (!isUniqueViolationOf(error, 'activities_client_uuid_key')) throw error;
      const updateId = await this.sentBefore(
        this.prisma,
        caller.principal,
        applicationId,
        body.clientUuid,
      );
      if (!updateId) throw error;
      return { replay: true, updateId };
    }
  }

  /** The writer takes back their own latest update, on its own day; the same press again is done. */
  async withdraw(
    caller: ProgressCaller,
    applicationId: string,
    updateId: string,
  ): Promise<HouseProgressView> {
    const actor = caller.principal.userId;
    await this.prisma.$transaction(async (tx) => {
      const house = await this.locked(tx, caller, applicationId);
      const update = await tx.activity.findFirst({
        where: { id: updateId, applicationId, type: CONSTRUCTION_ACTIVITY },
        select: { doneBy: true, doneOn: true, withdrawnBy: true, stage: true, outcome: true },
      });
      if (!update) throw notFound();
      if (update.doneBy !== actor) throw this.refused(actor);
      if (update.withdrawnBy === actor) {
        await this.audit.record(tx, {
          action: 'stage.withdrawn',
          entityType: 'application',
          entityId: applicationId,
          new: { stage: house.stage, activityId: updateId, unchanged: true },
        });
        return;
      }
      this.assertInWork(house);
      if ((await standingUpdates(tx, applicationId)).at(-1)?.id !== updateId)
        throw new ApiError('house.withdraw_not_latest', 409);
      if (!this.isToday(update.doneOn)) throw new ApiError('house.withdraw_day_over', 409);
      await this.takeBack(tx, [updateId], actor, null);
      const stage = await this.settle(tx, applicationId, house, caller.principal);
      await this.audit.record(tx, {
        action: 'stage.withdrawn',
        entityType: 'application',
        entityId: applicationId,
        old: { stage: house.stage, updateStage: update.stage, outcome: update.outcome },
        new: { stage, activityId: updateId },
      });
    });
    return this.readBack(caller.principal, applicationId);
  }

  /**
   * An official moves the house back to a finished stage: what was written as done from that stage
   * on no longer counts, and the stages after it wait again.
   */
  async stepBack(
    caller: ProgressCaller,
    applicationId: string,
    ifMatch: string | undefined,
    body: StepBackBody,
  ): Promise<HouseProgressView> {
    const actor = caller.principal.userId;
    if (caller.principal.kind !== 'staff') throw this.refused(actor);
    await this.prisma.$transaction(async (tx) => {
      const house = await this.locked(tx, caller, applicationId);
      this.assertInWork(house);
      assertIfMatch(ifMatch, house.updatedAt);
      const keys = await stageKeys(tx, house.projectId);
      const updates = await standingUpdates(tx, applicationId);
      const target = houseProgress(keys, updates).stages.find((s) => s.key === body.stage);
      if (target?.status !== 'completed') throw new ApiError('house.stage_not_done', 409);
      const from = keys.slice(keys.indexOf(body.stage));
      const undone = updates
        .filter((u) => u.outcome === 'stage_done' && from.includes(u.stage))
        .map((u) => u.id);
      await this.takeBack(tx, undone, actor, body.reason);
      const stage = await this.settle(tx, applicationId, house, caller.principal);
      await this.audit.record(tx, {
        action: 'stage.stepped_back',
        entityType: 'application',
        entityId: applicationId,
        old: { stage: house.stage },
        new: { stage, withdrawn: undone },
        reason: body.reason,
      });
    });
    return this.readBack(caller.principal, applicationId);
  }

  /** Writes one update, or finds the one the phone's id had written before. */
  private async write(
    tx: Tx,
    caller: ProgressCaller,
    applicationId: string,
    body: ConstructionUpdateBody,
  ): Promise<Accepted> {
    const { principal } = caller;
    const actor = principal.userId;
    const house = await this.locked(tx, caller, applicationId);
    const earlier = await this.sentBefore(tx, principal, applicationId, body.clientUuid);
    if (earlier) return { replay: true, updateId: earlier };
    this.assertInWork(house);
    await this.engine.checkStage(tx, principal, applicationId, body.stage);
    const progress = await this.progressOf(tx, applicationId, house.projectId);
    if (progress.current !== body.stage) throw new ApiError('house.stage_not_current', 409);
    const now = this.clock.now();
    const today = dhakaDate(now);
    if (body.on > today)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'on', code: 'validation.date_future' },
      ]);

    const { comment, issue } = await this.problemOf(tx, applicationId, body);
    const id = uuidv7();
    await tx.activity.create({
      data: {
        id,
        projectId: house.projectId,
        applicationId,
        type: CONSTRUCTION_ACTIVITY,
        stage: body.stage,
        outcome: body.outcome,
        doneBy: actor,
        // an update of its own day keeps its time; an earlier day's is placed at noon there
        doneAt: body.on === today ? now : new Date(`${body.on}T12:00:00+06:00`),
        comment,
        photosExpected: body.photoCount,
        clientUuid: body.clientUuid,
        createdBy: actor,
        updatedBy: actor,
      },
    });
    // the issue carries the update's own id, which is how the next stuck update finds it
    if (issue)
      await this.issues.raiseWith(tx, principal, house.projectId, {
        ...issue,
        clientUuid: body.clientUuid,
        applicationId,
      });
    const stage = await this.settle(tx, applicationId, house, principal);
    await this.audit.record(tx, {
      action: 'stage.progress',
      entityType: 'application',
      entityId: applicationId,
      old: { stage: house.stage },
      new: {
        stage,
        updateStage: body.stage,
        outcome: body.outcome,
        activityId: id,
        on: body.on,
        photoCount: body.photoCount,
      },
      clientUuid: body.clientUuid,
    });
    return { replay: false, updateId: id };
  }

  /**
   * The issue a stuck update raises: none while the one an earlier stuck update raised is open,
   * and what is written of the problem then stays with the update.
   */
  private async problemOf(
    tx: Tx,
    applicationId: string,
    body: ConstructionUpdateBody,
  ): Promise<{ comment: string | null; issue?: ConstructionUpdateBody['issue'] }> {
    const comment = body.comment ?? null;
    if (body.outcome !== 'blocked') return { comment };
    if (await this.stuckIssueOpen(tx, applicationId))
      return {
        comment: [comment, body.issue?.description].filter(Boolean).join('\n') || null,
      };
    if (!body.issue)
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'issue', code: 'house.issue_needed' },
      ]);
    return { comment, issue: body.issue };
  }

  /**
   * The house or the tube well as the caller reaches it; anyone else, and an application that is
   * no work done stage by stage, 404.
   */
  private async reached(
    db: Tx,
    { principal, scope }: ProgressCaller,
    applicationId: string,
  ): Promise<House> {
    if (principal.kind === 'volunteer' && (await isBlockedVolunteer(db, principal.userId)))
      throw notFound();
    if (!(await this.access.reaches(scope, { applicationId }, db))) throw notFound();
    const house = await db.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: HOUSE,
    });
    if (!isStagedWork(house, house.project.workflowDefinition.key)) throw notFound();
    return house;
  }

  /** The house read again under its lock, so every check sees what the write will change. */
  async locked(tx: Tx, caller: ProgressCaller, applicationId: string): Promise<House> {
    await this.reached(tx, caller, applicationId);
    await lockApplication(tx, applicationId);
    return this.reached(tx, caller, applicationId);
  }

  /**
   * A house under its lock, for what the office does with a house alone: its completion and the
   * decision on who receives it. Work that is settled by its vouchers is not found here.
   */
  async lockedHouse(tx: Tx, caller: ProgressCaller, applicationId: string): Promise<House> {
    const house = await this.locked(tx, caller, applicationId);
    if (!workOf(house).completedByOffice) throw notFound();
    return house;
  }

  private refused(actor: string): ApiError {
    this.access.denied(actor, PROGRESS_PERMISSION, 'application');
    return new ApiError('permission.denied', 403);
  }

  assertInWork(house: House): void {
    if (house.project.status !== 'active') throw new ApiError('workflow.guard.project_active', 409);
    if (house.status !== 'implementation') throw new ApiError('house.not_in_work', 409);
  }

  /** The update the phone's id already wrote for the caller, if any; another's is refused. */
  private async sentBefore(
    db: Tx,
    principal: Principal,
    applicationId: string,
    clientUuid: string,
  ): Promise<string | null> {
    const earlier = await db.activity.findUnique({
      where: { clientUuid },
      select: { id: true, applicationId: true, createdBy: true, type: true },
    });
    if (!earlier) return null;
    if (
      earlier.type !== CONSTRUCTION_ACTIVITY ||
      earlier.applicationId !== applicationId ||
      earlier.createdBy !== principal.userId
    )
      throw new ApiError('house.update_taken', 409);
    return earlier.id;
  }

  /** Whether an issue a stuck update of the house raised still waits for its solution. */
  private async stuckIssueOpen(tx: Tx, applicationId: string): Promise<boolean> {
    const stuck = await tx.activity.findMany({
      where: {
        applicationId,
        type: CONSTRUCTION_ACTIVITY,
        outcome: 'blocked',
        clientUuid: { not: null },
      },
      select: { clientUuid: true },
    });
    if (!stuck.length) return false;
    const open = await tx.issue.count({
      where: {
        applicationId,
        status: { not: 'resolved' },
        clientUuid: { in: stuck.map((s) => s.clientUuid!) },
      },
    });
    return open > 0;
  }

  private async takeBack(
    tx: Tx,
    ids: string[],
    actor: string,
    reason: string | null,
  ): Promise<void> {
    const now = this.clock.now();
    await tx.activity.updateMany({
      where: { id: { in: ids }, withdrawnAt: null },
      data: {
        withdrawnAt: now,
        withdrawnBy: actor,
        withdrawnReason: reason,
        updatedAt: now,
        updatedBy: actor,
      },
    });
  }

  /**
   * Writes where the house stands now, read from the updates that count; answers its stage. Work
   * that is settled by its vouchers sends them with its last stage, when one with its photo is in.
   */
  private async settle(
    tx: Tx,
    applicationId: string,
    house: House,
    principal: Principal,
  ): Promise<string> {
    const actor = principal.userId;
    const progress = await this.progressOf(tx, applicationId, house.projectId);
    const stored = new Set(
      (
        await tx.constructionStage.findMany({
          where: { applicationId },
          select: { stageKey: true },
        })
      ).map((s) => s.stageKey),
    );
    for (const s of progress.stages) {
      const data = {
        status: s.status,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        lastActivityId: s.lastUpdateId,
        updatedBy: actor,
      };
      if (stored.has(s.key))
        await tx.constructionStage.update({
          where: { applicationId_stageKey: { applicationId, stageKey: s.key } },
          data,
        });
      // a stage the house has never reached has no row
      else if (s.status !== 'pending')
        await tx.constructionStage.create({
          data: { id: uuidv7(), applicationId, stageKey: s.key, createdBy: actor, ...data },
        });
    }
    const stage = standsAt(progress, workOf(house).entryStage);
    await tx.application.update({
      where: { id: applicationId },
      data: { stage, updatedAt: this.clock.now(), updatedBy: actor },
    });
    if (workOf(house).completedByOffice) return stage;
    await this.evidence.advance(tx, principal, applicationId);
    const now = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { stage: true },
    });
    return now.stage ?? stage;
  }

  private async progressOf(tx: Tx, applicationId: string, projectId: string) {
    return houseProgress(await stageKeys(tx, projectId), await standingUpdates(tx, applicationId));
  }

  /**
   * Whether the work is open for an update: a house has both its people now (one who stopped
   * working leaves a place open), a tube well has got its first advance.
   */
  private async isOpen(applicationId: string, house: House): Promise<boolean> {
    const { needs } = workOf(house);
    if (!needs.length) return house.stage !== null;
    const held = await this.prisma.workAssignment.count({
      where: {
        targetType: 'application',
        targetId: applicationId,
        kind: { in: [...needs] },
        activeTo: null,
      },
    });
    return held === needs.length;
  }

  private isToday(day: Date | null): boolean {
    return day?.toISOString().slice(0, 10) === dhakaDate(this.clock.now());
  }

  /** The house as a write leaves it. */
  async readBack(principal: Principal, applicationId: string): Promise<HouseProgressView> {
    const house = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: HOUSE,
    });
    return this.view(principal, applicationId, house);
  }

  private async view(
    principal: Principal,
    applicationId: string,
    house: House,
  ): Promise<HouseProgressView> {
    const db = this.prisma;
    const official = principal.kind === 'staff';
    // what the office does with a house alone: its vouchers, its completion and its receiver
    const ofHouse = workOf(house).completedByOffice;
    const access = await this.access.load(principal.userId);
    const inWork = house.status === 'implementation' && house.project.status === 'active';
    const holds = (permission: string) =>
      reachesApplication(this.access, principal, access, permission, applicationId);
    const may = async (permission: string) => inWork && holds(permission);
    // a house's vouchers are money papers: the office's alone, as `files.ts` reads them
    const seesVouchers = ofHouse && official && (await anyOf(HOUSE_VOUCHER_READERS, holds));
    const writes = await may(PROGRESS_PERMISSION);
    const decides =
      ofHouse &&
      official &&
      (await may(APPROVE_PERMISSION)) &&
      (await this.engine.mayApprove(db, principal, applicationId));
    const {
      stages,
      updates: standing,
      progress,
      withoutPhoto,
      waiting,
    } = await houseState(db, { id: applicationId, projectId: house.projectId });
    const rows = await db.activity.findMany({
      where: { applicationId, type: CONSTRUCTION_ACTIVITY },
      orderBy: { id: 'desc' },
      take: UPDATES_READ,
      select: {
        id: true,
        stage: true,
        outcome: true,
        doneOn: true,
        doneAt: true,
        comment: true,
        photosExpected: true,
        withdrawnAt: true,
        withdrawnReason: true,
        doneByRef: PERSON,
        withdrawnByRef: PERSON,
      },
    });
    const links = await db.fileLink.findMany({
      where: {
        entityType: 'activity',
        entityId: { in: rows.map((r) => r.id) },
        file: { deletedAt: null },
      },
      orderBy: { id: 'asc' },
      select: { entityId: true, fileId: true },
    });
    const named = (p: { id: string; displayName: string } | null) =>
      p && (official || p.id === principal.userId) ? { userId: p.id, name: p.displayName } : null;
    const last = standing.at(-1)?.id;
    return {
      applicationId,
      status: house.status,
      outcome: house.outcome,
      currentStage: progress.current,
      stages: stages.map((s, i) => {
        const state = progress.stages.at(i)!;
        return {
          key: s.key,
          label: s.label,
          status: state.status,
          startedAt: state.startedAt?.toISOString() ?? null,
          completedAt: state.completedAt?.toISOString() ?? null,
        };
      }),
      updates: rows.map((r) => ({
        id: r.id,
        stage: r.stage ?? '',
        outcome: progressOutcome(r.outcome),
        on: r.doneOn!.toISOString().slice(0, 10),
        at: r.doneAt.toISOString(),
        by: named(r.doneByRef),
        comment: r.comment,
        photoCount: r.photosExpected ?? 0,
        photoFileIds: links.filter((l) => l.entityId === r.id).map((l) => l.fileId),
        withdrawn: r.withdrawnAt
          ? {
              at: r.withdrawnAt.toISOString(),
              by: named(r.withdrawnByRef),
              reason: r.withdrawnReason,
            }
          : null,
        mayWithdraw:
          writes && r.doneByRef.id === principal.userId && r.id === last && this.isToday(r.doneOn),
      })),
      mayRecord: writes && progress.current !== null && (await this.isOpen(applicationId, house)),
      mayStepBack: writes && official && progress.stages.some((s) => s.status === 'completed'),
      missing: {
        stages: progress.stages.filter((s) => s.status !== 'completed').length,
        photosOf: withoutPhoto,
        photosWaiting: waiting,
        openIssues: await openIssuesOf(db, applicationId),
      },
      stuckIssueOpen: await this.stuckIssueOpen(db, applicationId),
      vouchers: seesVouchers ? await vouchersOf(db, applicationId) : null,
      mayAddVoucher:
        seesVouchers && house.project.status === 'active' && (await holds('file.upload')),
      mayComplete: ofHouse && (await may('application.review')),
      completed: house.completedAt
        ? { at: house.completedAt.toISOString(), by: named(house.completedByRef) }
        : null,
      successions: await successionsOf(db, applicationId, official),
      mayDecideSuccession: decides,
      familyMembers: decides ? await familyOf(db, house.beneficiaryId) : [],
      etag: etagOf(house.updatedAt),
    };
  }
}

/** The stage by stage work of the house's or the tube well's project. */
function workOf(house: House): StagedWork {
  const work = stagedWork(house.project.workflowDefinition.key);
  if (!work) throw notFound();
  return work;
}

/** Whether any of the permissions holds, asked one after the other. */
async function anyOf(permissions: readonly string[], holds: (p: string) => Promise<boolean>) {
  for (const permission of permissions) if (await holds(permission)) return true;
  return false;
}

async function vouchersOf(db: Tx, applicationId: string) {
  const files = await db.file.findMany({
    where: {
      kind: 'voucher',
      deletedAt: null,
      fileLinksFile: { some: { entityType: 'application', entityId: applicationId } },
    },
    orderBy: { id: 'desc' },
    select: { id: true, mime: true, uploadedAt: true },
  });
  return files.map((f) => ({ fileId: f.id, mime: f.mime, at: f.uploadedAt.toISOString() }));
}

const stageKeys = async (db: Tx, projectId: string) =>
  (await stagesOf(db, projectId)).map((s) => s.key);
