import { createHash } from 'node:crypto';
import type { ApplicationVolunteersBody } from '@css/shared';
import { applicationWhere, type Scope, VISITED_WORKFLOW } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { IdempotencyService } from '../idempotency/idempotency.service.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import type { RowResult } from './bulk.js';
import { applicationPlace, blockedAmong, projectAreaOf, workingIn } from './work-assignments.js';

const PERMISSION = 'volunteer.assign_project';
const BATCH_TRANSACTION = { maxWait: 5_000, timeout: 60_000 };

/** The states an application waits in for its volunteer and its visit. */
const VOLUNTEER_GIVEN_WHILE = ['submitted', 'under_review'];

/** The volunteer of the request: working on the project in one area. */
interface Taker {
  volunteerId: string;
  userId: string;
  regionLocationId: string;
  mobile: string | null;
  /** The project's area of an application, compared with the one the volunteer works in. */
  areaOf: Awaited<ReturnType<typeof projectAreaOf>>;
}

/**
 * The volunteer of a tree planting application (docs/BUSINESS_RULES.md, "Tree planting"): the
 * office gives each application that has none to one volunteer of the project, who verifies it
 * on site and later gives it its saplings. An official whose `volunteer.assign_project` reaches
 * the applications gives up to fifty at once, each on its own, so a refused one never stops the
 * others; the volunteer is told once. An application that already has its volunteer moves to
 * another one by a transfer, never here.
 */
export class ApplicationVolunteersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly events: ProjectEvents,
  ) {}

  async give(
    viewer: { principal: Principal; scope: Scope },
    projectId: string,
    key: string | undefined,
    body: ApplicationVolunteersBody,
  ): Promise<{ replay: boolean; results: RowResult[] }> {
    const { principal } = viewer;
    const reached = await this.reached(
      viewer,
      projectId,
      body.applications.map((a) => a.applicationId),
    );
    return this.idempotency.runWithKey<RowResult>(
      key,
      { userId: principal.userId, deviceSessionId: principal.sessionId },
      body.applications.length,
      async (tx) => {
        const taker = await this.taker(tx, projectId, body.volunteerUserId);
        const results = new Map<string, RowResult>();
        let given = 0;
        // the applications are locked in one order, so two requests over the same ones never cross
        const rows = [...body.applications].sort((a, b) =>
          a.applicationId.localeCompare(b.applicationId),
        );
        for (const row of rows) {
          const result = await this.row(tx, principal, row, taker, reached.has(row.applicationId));
          results.set(row.clientUuid, result);
          if (result.result === 'done') given += 1;
        }
        if (given)
          await this.events.housesGiven(tx, {
            projectId,
            userId: taker.userId,
            count: given,
            about: key ?? projectId,
            actorId: principal.userId,
          });
        const answered = body.applications.map((a) => results.get(a.clientUuid)!);
        // the request itself, also when every application of it was refused
        await this.audit.record(tx, {
          action: 'application.bulk_volunteer',
          entityType: 'project',
          entityId: projectId,
          new: {
            volunteerUserId: body.volunteerUserId,
            rows: answered.length,
            done: given,
          },
        });
        return answered;
      },
      { requestHash: requestHashOf(projectId, body), ...BATCH_TRANSACTION },
    );
  }

  /**
   * Those of the applications the caller may give a volunteer. 403 for a volunteer, 404 when the
   * project is no tree planting project or none of them is in the caller's reach, 409 when the
   * project does not run.
   */
  private async reached(
    { principal, scope }: { principal: Principal; scope: Scope },
    projectId: string,
    applicationIds: string[],
  ): Promise<Set<string>> {
    if (principal.kind !== 'staff') {
      this.access.denied(principal.userId, PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const rows = await this.prisma.application.findMany({
      where: {
        AND: [
          {
            id: { in: applicationIds },
            projectId,
            deletedAt: null,
            project: { workflowDefinition: { key: VISITED_WORKFLOW } },
          },
          applicationWhere(scope),
        ],
      },
      select: { id: true },
    });
    if (!rows.length) throw new ApiError('permission.not_found', 404);
    // a project that does not run takes no new volunteer, as it takes no transfer
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { status: true },
    });
    if (project?.status !== 'active') throw new ApiError('workflow.guard.project_active', 409);
    return new Set(rows.map((r) => r.id));
  }

  /** The volunteer of the request; 422 for one who does not work on the project or is blocked. */
  private async taker(tx: Tx, projectId: string, userId: string): Promise<Taker> {
    // held until the applications are given, so a volunteer whose work on the project ends at the
    // same moment either keeps none of them or is refused here
    await tx.$queryRaw`
      SELECT pv.id FROM project_volunteers pv JOIN volunteers v ON v.id = pv.volunteer_id
       WHERE pv.project_id = ${projectId}::uuid AND pv.ended_at IS NULL AND v.user_id = ${userId}::uuid
       ORDER BY pv.id FOR SHARE OF pv`;
    const row = await tx.projectVolunteer.findFirst({
      where: workingIn(projectId, undefined, userId),
      select: {
        regionLocationId: true,
        volunteer: { select: { id: true, user: { select: { mobile: true } } } },
      },
    });
    if (!row || (await blockedAmong(tx, [row.volunteer.id])).size)
      throw new ApiError('application.volunteer_unfit', 422);
    return {
      volunteerId: row.volunteer.id,
      userId,
      regionLocationId: row.regionLocationId,
      mobile: row.volunteer.user.mobile,
      areaOf: await projectAreaOf(tx, projectId),
    };
  }

  /** One application on its own savepoint: a refusal is its result, and the others stand. */
  private async row(
    tx: Tx,
    principal: Principal,
    row: ApplicationVolunteersBody['applications'][number],
    taker: Taker,
    inReach: boolean,
  ): Promise<RowResult> {
    await tx.$executeRaw`SAVEPOINT volunteer_row`;
    try {
      if (!inReach) throw new ApiError('permission.not_found', 404);
      const status = await this.giveOne(tx, principal, row, taker);
      await tx.$executeRaw`RELEASE SAVEPOINT volunteer_row`;
      return {
        clientUuid: row.clientUuid,
        result: 'done',
        code: null,
        serverId: row.applicationId,
        status,
        stage: null,
      };
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT volunteer_row`;
      // only a refusal is an application's result; a lost connection or a lock fails the request
      if (!(error instanceof ApiError)) throw error;
      return {
        clientUuid: row.clientUuid,
        result: 'failed',
        code: error.code,
        serverId: row.applicationId,
        status: null,
        stage: null,
      };
    }
  }

  private async giveOne(
    tx: Tx,
    principal: Principal,
    row: ApplicationVolunteersBody['applications'][number],
    taker: Taker,
  ): Promise<string> {
    const { applicationId } = row;
    await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        status: true,
        ownerVolunteerId: true,
        updatedAt: true,
        regionLocationId: true,
        districtId: true,
        beneficiary: { select: { mobile: true } },
      },
    });
    if (!VOLUNTEER_GIVEN_WHILE.includes(application.status))
      throw new ApiError('application.volunteer_not_open', 409);
    if (application.ownerVolunteerId) throw new ApiError('application.volunteer_given', 409);
    assertIfMatch(row.ifMatch, application.updatedAt);
    if (!taker.areaOf(applicationPlace(application)).includes(taker.regionLocationId))
      throw new ApiError('application.volunteer_other_area', 422);
    // the database refuses it at the commit, for the whole request; here it is this row's refusal
    const mobile = application.beneficiary?.mobile ?? null;
    if (mobile !== null && mobile === taker.mobile)
      throw new ApiError('beneficiary.mobile_is_volunteer_mobile', 409);
    const now = this.clock.now();
    await tx.application.update({
      where: { id: applicationId },
      data: { ownerVolunteerId: taker.volunteerId, updatedAt: now, updatedBy: principal.userId },
    });
    await this.audit.record(tx, {
      action: 'application.volunteer_given',
      entityType: 'application',
      entityId: applicationId,
      old: { ownerVolunteerId: null },
      new: { ownerVolunteerId: taker.volunteerId, volunteerUserId: taker.userId },
    });
    return application.status;
  }
}

/** What a key stands for: the project, the volunteer and the applications as sent. */
function requestHashOf(projectId: string, body: ApplicationVolunteersBody): string {
  const rows = [...body.applications]
    .map((a) => `${a.clientUuid}|${a.applicationId}|${a.ifMatch}`)
    .sort()
    .join('\n');
  return createHash('sha256')
    .update(`${projectId}\n${body.volunteerUserId}\n${rows}`)
    .digest('hex');
}
