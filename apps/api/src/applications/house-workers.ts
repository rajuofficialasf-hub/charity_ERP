import { createHash } from 'node:crypto';
import { daeeGenderAllowed } from '@css/shared';
import {
  type HouseWorkerKind,
  type HouseWorkersBody,
  STAGED_WORKFLOWS,
  type StagedWork,
  stagedWork,
} from '@css/shared/construction';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { applicationWhere, HOUSE_CONSTRUCTION_WORKFLOW, type Scope } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { IdempotencyService } from '../idempotency/idempotency.service.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import type { RowResult } from './bulk.js';
import { reachesApplication } from './callers.js';
import { daeesWhere, WORKERS_GIVEN_WHILE } from './daee.js';
import {
  applicationPlace,
  blockedAmong,
  giveWork,
  projectAreaOf,
  workingIn,
} from './work-assignments.js';

const PERMISSION = 'volunteer.assign_project';
const BATCH_TRANSACTION = { maxWait: 5_000, timeout: 60_000 };

const candidate = z.object({
  userId: z.uuid(),
  name: z.string(),
  /** The houses the person holds now on this project in this work. */
  activeCount: z.number().int(),
  /** How many of the chosen houses may be given to the person: the area, and a woman's দায়ী. */
  fits: z.number().int(),
});
/** The people the office may give the chosen houses (contract `HouseWorkerCandidates`). */
export const houseWorkerCandidatesSchema = z.object({
  paidVolunteers: z.array(candidate),
  daees: z.array(candidate),
});
export type HouseWorkerCandidates = z.infer<typeof houseWorkerCandidatesSchema>;

/** A person the request gives the houses to, with the one area they work in on the project. */
interface Worker {
  kind: HouseWorkerKind;
  userId: string;
  regionLocationId: string;
  genderCode: string | null;
}

/** What each house of a request is given with: its people, the work and the area rule. */
interface Given {
  workers: Worker[];
  work: StagedWork;
  areaOf: Awaited<ReturnType<typeof projectAreaOf>>;
}

/** The paid volunteers of a project: working on it with accepted rules, active, marked paid. */
const paidWhere = (
  projectId: string,
  regionLocationId: string | { in: string[] } | undefined,
  userId?: string,
) => ({ ...workingIn(projectId, regionLocationId, userId), isPaid: true });

/**
 * The two people of an approved house (docs/BUSINESS_RULES.md, "House construction"): one paid
 * volunteer, who writes its progress, and one Local দায়ী, both working on the project in the
 * house's area. An official whose `volunteer.assign_project` reaches the houses gives up to fifty
 * of them their people at once, each house on its own, so a refused one never stops the others;
 * the second person given starts the work of the house. A later person takes the earlier one's
 * place from that day. A tube well of a safe water project may be given a paid volunteer the same
 * way and no Local দায়ী; it needs neither, and its first advance starts its work.
 */
export class HouseWorkersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly engine: WorkflowEngine,
    private readonly events: ProjectEvents,
  ) {}

  async assign(
    viewer: { principal: Principal; scope: Scope },
    projectId: string,
    key: string | undefined,
    body: HouseWorkersBody,
  ): Promise<{ replay: boolean; results: RowResult[] }> {
    const { principal } = viewer;
    const { reached, work } = await this.reached(
      viewer,
      projectId,
      body.houses.map((h) => h.applicationId),
    );
    if (body.daeeUserId && !work.gives.includes('local_daee'))
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'daeeUserId', code: 'house.daee_not_taken' },
      ]);
    return this.idempotency.runWithKey<RowResult>(
      key,
      { userId: principal.userId, deviceSessionId: principal.sessionId },
      body.houses.length,
      async (tx) => {
        const workers = await this.workers(tx, projectId, body);
        const areaOf = await projectAreaOf(tx, projectId);
        const results = new Map<string, RowResult>();
        const given = new Map<string, number>();
        // the houses are locked in one order, so two requests over the same ones never cross
        const houses = [...body.houses].sort((a, b) =>
          a.applicationId.localeCompare(b.applicationId),
        );
        for (const house of houses) {
          const { result, changed } = await this.house(
            tx,
            principal,
            projectId,
            house,
            { workers, work, areaOf },
            reached.has(house.applicationId),
          );
          results.set(house.clientUuid, result);
          for (const userId of new Set(changed)) given.set(userId, (given.get(userId) ?? 0) + 1);
        }
        for (const [userId, count] of given)
          await this.events.housesGiven(tx, {
            projectId,
            userId,
            count,
            about: key ?? projectId,
            actorId: principal.userId,
          });
        const rows = body.houses.map((h) => results.get(h.clientUuid)!);
        // the request itself, also when every house of it was refused
        await this.audit.record(tx, {
          action: 'application.bulk_workers',
          entityType: 'project',
          entityId: projectId,
          new: {
            ...(body.paidVolunteerUserId ? { paidVolunteerUserId: body.paidVolunteerUserId } : {}),
            ...(body.daeeUserId ? { daeeUserId: body.daeeUserId } : {}),
            rows: rows.length,
            done: rows.filter((r) => r.result === 'done').length,
          },
        });
        return rows;
      },
      { requestHash: requestHashOf(projectId, body), ...BATCH_TRANSACTION },
    );
  }

  /** The project's paid volunteers and Local দায়ীs in the areas of the chosen houses. */
  async candidates(
    viewer: { principal: Principal; scope: Scope },
    projectId: string,
    houseIds: string[],
  ): Promise<HouseWorkerCandidates> {
    const { reached, work } = await this.reached(viewer, projectId, houseIds);
    if (reached.size !== houseIds.length) throw new ApiError('permission.not_found', 404);
    const [rows, areaOf] = await Promise.all([
      this.prisma.application.findMany({
        where: { id: { in: houseIds } },
        select: {
          regionLocationId: true,
          districtId: true,
          beneficiary: { select: { genderCode: true } },
        },
      }),
      projectAreaOf(this.prisma, projectId),
    ]);
    // each house with the project's areas whose people serve it
    const houses = rows.map((h) => ({ ...h, areas: areaOf(applicationPlace(h)) }));
    const regions = { in: [...new Set(houses.flatMap((h) => h.areas))] };
    const select = {
      regionLocationId: true,
      volunteer: {
        select: {
          id: true,
          genderCode: true,
          user: { select: { id: true, displayName: true } },
        },
      },
    } as const;
    const [paid, daees] = await Promise.all([
      this.prisma.projectVolunteer.findMany({ where: paidWhere(projectId, regions), select }),
      work.gives.includes('local_daee')
        ? this.prisma.projectVolunteer.findMany({ where: daeesWhere(projectId, regions), select })
        : [],
    ]);
    const people = [...paid, ...daees];
    const [blocked, held] = await Promise.all([
      blockedAmong(
        this.prisma,
        people.map((p) => p.volunteer.id),
      ),
      this.prisma.workAssignment.groupBy({
        by: ['assigneeUserId', 'kind'],
        where: {
          projectId,
          targetType: 'application',
          activeTo: null,
          assigneeUserId: { in: people.map((p) => p.volunteer.user.id) },
        },
        _count: { _all: true },
      }),
    ]);
    const listOf = (kind: HouseWorkerKind, rows: typeof paid) =>
      rows
        .filter((r) => !blocked.has(r.volunteer.id))
        .map((r) => ({
          userId: r.volunteer.user.id,
          name: r.volunteer.user.displayName,
          activeCount:
            held.find((h) => h.assigneeUserId === r.volunteer.user.id && h.kind === kind)?._count
              ._all ?? 0,
          fits: houses.filter(
            (h) =>
              h.areas.includes(r.regionLocationId) &&
              (kind === 'paid_volunteer' ||
                daeeGenderAllowed(h.beneficiary?.genderCode ?? null, r.volunteer.genderCode)),
          ).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'bn') || a.userId.localeCompare(b.userId));
    return { paidVolunteers: listOf('paid_volunteer', paid), daees: listOf('local_daee', daees) };
  }

  /**
   * Those of the houses, or tube wells, the caller may give people to, with the stage by stage
   * work of their project. 403 for a volunteer, 404 when the project has no such work or none of
   * them is in the caller's reach.
   */
  private async reached(
    { principal, scope }: { principal: Principal; scope: Scope },
    projectId: string,
    houseIds: string[],
  ): Promise<{ reached: Set<string>; work: StagedWork }> {
    if (principal.kind !== 'staff') {
      this.access.denied(principal.userId, PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const rows = await this.prisma.application.findMany({
      where: {
        AND: [
          {
            id: { in: houseIds },
            projectId,
            deletedAt: null,
            project: { workflowDefinition: { key: { in: [...STAGED_WORKFLOWS] } } },
          },
          applicationWhere(scope),
        ],
      },
      select: { id: true, project: { select: { workflowDefinition: { select: { key: true } } } } },
    });
    const work = stagedWork(rows[0]?.project.workflowDefinition.key);
    if (!work) throw new ApiError('permission.not_found', 404);
    return { reached: new Set(rows.map((r) => r.id)), work };
  }

  /** The people of the request; 422 for one who does not do that work on the project. */
  private async workers(tx: Tx, projectId: string, body: HouseWorkersBody): Promise<Worker[]> {
    const select = {
      regionLocationId: true,
      volunteer: { select: { id: true, genderCode: true } },
    } as const;
    // held until the houses are given, so a person whose work on the project ends at the same
    // moment either keeps none of them or is refused here
    await tx.$queryRaw`
      SELECT pv.id FROM project_volunteers pv JOIN volunteers v ON v.id = pv.volunteer_id
       WHERE pv.project_id = ${projectId}::uuid AND pv.ended_at IS NULL
         AND v.user_id IN (${body.paidVolunteerUserId ?? null}::uuid, ${body.daeeUserId ?? null}::uuid)
       ORDER BY pv.id FOR SHARE OF pv`;
    const found: Worker[] = [];
    const add = async (
      kind: HouseWorkerKind,
      userId: string,
      where: ReturnType<typeof paidWhere> | ReturnType<typeof daeesWhere>,
      code: string,
    ) => {
      const row = await tx.projectVolunteer.findFirst({ where, select });
      if (!row || (await blockedAmong(tx, [row.volunteer.id])).size) throw new ApiError(code, 422);
      found.push({
        kind,
        userId,
        regionLocationId: row.regionLocationId,
        genderCode: row.volunteer.genderCode,
      });
    };
    if (body.paidVolunteerUserId)
      await add(
        'paid_volunteer',
        body.paidVolunteerUserId,
        paidWhere(projectId, undefined, body.paidVolunteerUserId),
        'house.not_paid_volunteer',
      );
    if (body.daeeUserId)
      await add(
        'local_daee',
        body.daeeUserId,
        daeesWhere(projectId, undefined, body.daeeUserId),
        'daee.not_project_daee',
      );
    return found;
  }

  /** One house on its own savepoint: a refusal is its result, and the others stand. */
  private async house(
    tx: Tx,
    principal: Principal,
    projectId: string,
    house: HouseWorkersBody['houses'][number],
    given: Given,
    inReach: boolean,
  ): Promise<{ result: RowResult; changed: string[] }> {
    await tx.$executeRaw`SAVEPOINT house_row`;
    try {
      if (!inReach) throw new ApiError('permission.not_found', 404);
      const { status, stage, changed } = await this.give(tx, principal, projectId, house, given);
      await tx.$executeRaw`RELEASE SAVEPOINT house_row`;
      return {
        result: {
          clientUuid: house.clientUuid,
          result: 'done',
          code: null,
          serverId: house.applicationId,
          status,
          stage,
        },
        changed,
      };
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT house_row`;
      // only a refusal is a house's result; a lost connection or a lock fails the whole request
      if (!(error instanceof ApiError)) throw error;
      return {
        result: {
          clientUuid: house.clientUuid,
          result: 'failed',
          code: error.code,
          serverId: house.applicationId,
          status: null,
          stage: null,
        },
        changed: [],
      };
    }
  }

  private async give(
    tx: Tx,
    principal: Principal,
    projectId: string,
    house: HouseWorkersBody['houses'][number],
    { workers, work, areaOf }: Given,
  ): Promise<{ status: string; stage: string | null; changed: string[] }> {
    const { applicationId } = house;
    const actorId = principal.userId;
    await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        status: true,
        stage: true,
        updatedAt: true,
        regionLocationId: true,
        districtId: true,
        beneficiary: { select: { genderCode: true } },
      },
    });
    if (!WORKERS_GIVEN_WHILE.includes(application.status))
      throw new ApiError('house.not_approved', 409);
    assertIfMatch(house.ifMatch, application.updatedAt);
    for (const worker of workers) {
      if (!areaOf(applicationPlace(application)).includes(worker.regionLocationId))
        throw new ApiError('house.worker_other_area', 422);
      if (
        worker.kind === 'local_daee' &&
        !daeeGenderAllowed(application.beneficiary?.genderCode ?? null, worker.genderCode)
      )
        throw new ApiError('daee.gender_mismatch', 422);
    }
    const now = this.clock.now();
    const changed: string[] = [];
    const before = new Map<string, string | null>();
    const after = new Map<string, string>();
    for (const worker of workers) {
      const field = worker.kind === 'paid_volunteer' ? 'paidVolunteerUserId' : 'daeeUserId';
      const given = await giveWork(tx, {
        projectId,
        applicationId,
        kind: worker.kind,
        userId: worker.userId,
        actorId,
        now,
      });
      before.set(field, given.previousUserId);
      after.set(field, worker.userId);
      if (given.changed) changed.push(worker.userId);
    }
    const stage = application.stage ?? (await this.startsWith(tx, principal, applicationId, work));
    if (changed.length || stage !== application.stage)
      await tx.application.update({
        where: { id: applicationId },
        data: { stage, updatedAt: now, updatedBy: actorId },
      });
    await this.audit.record(tx, {
      action: 'application.workers_assigned',
      entityType: 'application',
      entityId: applicationId,
      old: { stage: application.stage, ...Object.fromEntries(before) },
      new: { stage, ...Object.fromEntries(after), ...(changed.length ? {} : { unchanged: true }) },
    });
    return { status: application.status, stage, changed };
  }

  /**
   * The stage the work starts with once the house has both people, or null while one is missing.
   * Work that waits for nobody, a tube well, is never started by the people it is given.
   */
  private async startsWith(
    tx: Tx,
    principal: Principal,
    applicationId: string,
    work: StagedWork,
  ): Promise<string | null> {
    if (!work.needs.length) return null;
    const kinds = await tx.workAssignment.groupBy({
      by: ['kind'],
      where: {
        targetType: 'application',
        targetId: applicationId,
        activeTo: null,
        kind: { in: [...work.needs] },
      },
    });
    if (kinds.length < work.needs.length) return null;
    await this.engine.checkStage(tx, principal, applicationId, work.entryStage);
    return work.entryStage;
  }
}

/** What a key stands for: the project, the people and the houses as sent. */
function requestHashOf(projectId: string, body: HouseWorkersBody): string {
  const houses = [...body.houses]
    .map((h) => `${h.clientUuid}|${h.applicationId}|${h.ifMatch}`)
    .sort()
    .join('\n');
  return createHash('sha256')
    .update(`${projectId}\n${body.paidVolunteerUserId ?? ''}|${body.daeeUserId ?? ''}\n${houses}`)
    .digest('hex');
}

/** The states an application is a house of its project in: from its approval to its completion. */
export const HOUSE_STATES = ['approved', 'implementation', 'completed'];

/** The same as `isHouse` below, for a list of a construction project's houses. */
export const HOUSE_WHERE = {
  OR: [{ status: { in: HOUSE_STATES } }, { status: 'closed', approvedAt: { not: null } }],
} satisfies Prisma.ApplicationWhereInput;

/**
 * Whether an application is approved work done stage by stage, a house or a tube well; one closed
 * with its project stays such work, while one closed without an approval never was.
 */
export const isStagedWork = (
  application: { status: string; approvedAt: Date | null },
  workflow: string,
): boolean =>
  stagedWork(workflow) !== null &&
  (HOUSE_STATES.includes(application.status) ||
    (application.status === 'closed' && application.approvedAt !== null));

/** Whether an application is an approved house of a construction project. */
export const isHouse = (
  application: { status: string; approvedAt: Date | null },
  workflow: string,
): boolean => workflow === HOUSE_CONSTRUCTION_WORKFLOW && isStagedWork(application, workflow);

/**
 * Whether the reader may give the house, or the tube well, its people now: an official who reaches
 * it, once approved.
 */
export async function mayAssignHouseWorkers(
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  application: { id: string; status: string; workflow: string },
): Promise<boolean> {
  return (
    principal.kind === 'staff' &&
    stagedWork(application.workflow) !== null &&
    WORKERS_GIVEN_WHILE.includes(application.status) &&
    (await reachesApplication(access, principal, effective, PERMISSION, application.id))
  );
}
