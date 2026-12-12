import { DAEE_VOLUNTEER_TYPES, type DaeeAssignBody, daeeGenderAllowed, uuidv7 } from '@css/shared';
import { GENDERS } from '@css/shared/registration';
import { z } from 'zod';
import { type EffectiveAccess, WORKING_ASSIGNMENT } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { dhakaDate } from '../core/dhaka-day.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { ApplicationEvents } from '../notifications/application-events.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { assertReachesApplication, reachesApplication } from './callers.js';

const DAEE_PERMISSION = 'daee.assign';
/** The kind of the work assignment that gives an application's family its দায়ী. */
const DAEE_KIND = 'local_daee';
/** The states in which the family is given a দায়ী: once the application is approved. */
const DAEE_ASSIGNED_WHILE = ['approved', 'implementation'];
/** The stage the first দায়ী starts: the dawah classes. */
const TRAINING = 'training';

/** The দায়ী of an application as its record shows them (contract `ApplicationDaee`). */
export const applicationDaeeSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  /** The day the দায়ী took the family. */
  since: z.iso.date(),
});
export type ApplicationDaee = z.infer<typeof applicationDaeeSchema>;

/** A দায়ী the office may give an application's family (contract `DaeeCandidate`). */
export const daeeCandidateSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  type: z.enum(DAEE_VOLUNTEER_TYPES),
  gender: z.enum(GENDERS).nullable(),
  /** The families the দায়ী teaches now on this project. */
  activeCount: z.number().int(),
  /** Whether the দায়ী teaches this application's family now. */
  current: z.boolean(),
  /** Whether the beneficiary may be given this দায়ী: a woman takes only a woman. */
  allowed: z.boolean(),
});
export type DaeeCandidate = z.infer<typeof daeeCandidateSchema>;

const activeDaee = (applicationId: string) => ({
  targetType: 'application',
  targetId: applicationId,
  kind: DAEE_KIND,
  activeTo: null,
});

/** The active দায়ী of an application, or null before one is given. */
export async function daeeOf(
  db: Tx | PrismaService,
  applicationId: string,
): Promise<ApplicationDaee | null> {
  const row = await db.workAssignment.findFirst({
    where: activeDaee(applicationId),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { activeFrom: true, assigneeUser: { select: { id: true, displayName: true } } },
  });
  return row
    ? {
        userId: row.assigneeUser.id,
        name: row.assigneeUser.displayName,
        since: row.activeFrom.toISOString().slice(0, 10),
      }
    : null;
}

/** The project work of a দায়ী: applications, distribution and the dawah classes. */
const DAEE_PERMISSION_SET = 'application_distribution_dawah';

/**
 * The দায়ী volunteers of a project who may teach in a region: Local দায়ীs and both-type
 * volunteers working on it in that region with the dawah work, whose account is active (the
 * blocklist is checked apart).
 */
const daeesWhere = (projectId: string, regionLocationId: string, userId?: string) => ({
  ...WORKING_ASSIGNMENT,
  projectId,
  regionLocationId,
  permissionSet: DAEE_PERMISSION_SET,
  volunteer: {
    type: { in: [...DAEE_VOLUNTEER_TYPES] },
    user: { state: 'active' },
    ...(userId ? { userId } : {}),
  },
});

/**
 * The Local দায়ী of an approved self-reliance application. An official whose `daee.assign`
 * reaches the application gives the family a দায়ী of the project working in the application's
 * region; a female beneficiary is given only a female দায়ী. The first দায়ী starts the dawah
 * classes (the stage `training`, through the template's stage guards); a later one takes the place
 * of the earlier, whose assignment ends that day. The দায়ী and the volunteer who brought the
 * application hear of it.
 */
export class ApplicationDaeeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly events: ApplicationEvents,
  ) {}

  async assign(
    principal: Principal,
    applicationId: string,
    body: DaeeAssignBody,
    ifMatch: string | undefined,
  ): Promise<void> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    await this.assertMay(principal, access, applicationId);
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: string; updated_at: Date }[]>`
        SELECT status, updated_at FROM applications
         WHERE id = ${applicationId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!locked) throw new ApiError('permission.not_found', 404);
      if (!DAEE_ASSIGNED_WHILE.includes(locked.status))
        throw new ApiError('daee.application_not_approved', 409);
      assertIfMatch(ifMatch, locked.updated_at);
      const application = await tx.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: {
          projectId: true,
          regionLocationId: true,
          ownerVolunteerId: true,
          stage: true,
          beneficiary: { select: { genderCode: true } },
        },
      });
      // the gender rule needs the person; an application without one is not ready for classes
      if (!application.beneficiary) throw new ApiError('daee.application_not_approved', 409);
      const daee = await tx.projectVolunteer.findFirst({
        where: daeesWhere(
          application.projectId,
          application.regionLocationId,
          body.volunteerUserId,
        ),
        select: { volunteer: { select: { id: true, genderCode: true } } },
      });
      if (!daee || (await this.blocked(tx, daee.volunteer.id)))
        throw new ApiError('daee.not_project_daee', 422);
      if (
        !daeeGenderAllowed(application.beneficiary?.genderCode ?? null, daee.volunteer.genderCode)
      )
        throw new ApiError('daee.gender_mismatch', 422);

      const earlier = await tx.workAssignment.findMany({
        where: activeDaee(applicationId),
        select: { id: true, assigneeUserId: true },
      });
      const previousUserId = earlier[0]?.assigneeUserId ?? null;
      // the same দায়ী again changes nothing; the request is still a step of the log
      if (earlier.length === 1 && previousUserId === body.volunteerUserId) {
        await this.audit.record(tx, {
          action: 'application.daee_assigned',
          entityType: 'application',
          entityId: applicationId,
          old: { status: locked.status, stage: application.stage, daeeUserId: previousUserId },
          new: {
            status: locked.status,
            stage: application.stage,
            daeeUserId: body.volunteerUserId,
            unchanged: true,
          },
        });
        return;
      }
      const now = this.clock.now();
      const today = new Date(`${dhakaDate(now)}T00:00:00Z`);
      if (earlier.length)
        await tx.workAssignment.updateMany({
          where: { id: { in: earlier.map((e) => e.id) } },
          data: { activeTo: today, updatedAt: now, updatedBy: actor },
        });
      // written in SQL: the row's generated list column takes no value, which Prisma would send
      await tx.$executeRaw`
        INSERT INTO work_assignments (id, project_id, assignee_user_id, kind, target_type,
                                      target_id, active_from, created_at, created_by, updated_at,
                                      updated_by)
        VALUES (${uuidv7()}::uuid, ${application.projectId}::uuid,
                ${body.volunteerUserId}::uuid, ${DAEE_KIND}, 'application', ${applicationId}::uuid,
                ${dhakaDate(now)}::date, ${now}, ${actor}::uuid, ${now}, ${actor}::uuid)`;
      // the first দায়ী starts the classes, through the template's guards of that stage
      const stage = application.stage ?? TRAINING;
      if (!application.stage) await this.engine.checkStage(tx, principal, applicationId, TRAINING);
      await tx.application.update({
        where: { id: applicationId },
        data: { stage, updatedAt: now, updatedBy: actor },
      });
      await this.audit.record(tx, {
        action: 'application.daee_assigned',
        entityType: 'application',
        entityId: applicationId,
        old: { status: locked.status, stage: application.stage, daeeUserId: previousUserId },
        new: {
          status: locked.status,
          stage,
          daeeUserId: body.volunteerUserId,
          previousUserId,
        },
      });
      await this.events.publishDaee(tx, {
        application: {
          id: applicationId,
          projectId: application.projectId,
          ownerVolunteerId: application.ownerVolunteerId,
        },
        daeeUserId: body.volunteerUserId,
        actorId: actor,
      });
    });
  }

  /**
   * The দায়ীs the office may give the application's family: the project's দায়ী volunteers working
   * in the application's region, with their gender, how many families each teaches on the project,
   * whether they teach this one, and whether this beneficiary may take them.
   */
  async candidates(
    principal: Principal,
    projectId: string,
    applicationId: string,
  ): Promise<DaeeCandidate[]> {
    const access = await this.access.load(principal.userId);
    await this.assertMay(principal, access, applicationId);
    const application = await this.prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: {
        projectId: true,
        regionLocationId: true,
        beneficiary: { select: { genderCode: true } },
      },
    });
    // the application of another project is not this project's to list
    if (application.projectId !== projectId) throw new ApiError('permission.not_found', 404);
    const rows = await this.prisma.projectVolunteer.findMany({
      where: daeesWhere(projectId, application.regionLocationId),
      select: {
        volunteer: {
          select: {
            id: true,
            type: true,
            genderCode: true,
            user: { select: { id: true, displayName: true } },
          },
        },
      },
    });
    const userIds = rows.map((r) => r.volunteer.user.id);
    const [blocked, active] = await Promise.all([
      this.prisma.blocklist.findMany({
        where: {
          subjectType: 'volunteer',
          subjectId: { in: rows.map((r) => r.volunteer.id) },
          active: true,
        },
        select: { subjectId: true },
      }),
      this.prisma.workAssignment.findMany({
        where: {
          projectId,
          kind: DAEE_KIND,
          targetType: 'application',
          activeTo: null,
          assigneeUserId: { in: userIds },
        },
        select: { assigneeUserId: true, targetId: true },
      }),
    ]);
    const blockedIds = new Set(blocked.map((b) => b.subjectId));
    const beneficiaryGender = application.beneficiary?.genderCode ?? null;
    return rows
      .filter((r) => !blockedIds.has(r.volunteer.id))
      .map((r) => {
        const own = active.filter((a) => a.assigneeUserId === r.volunteer.user.id);
        const gender = z.enum(GENDERS).nullable().catch(null).parse(r.volunteer.genderCode);
        return {
          userId: r.volunteer.user.id,
          name: r.volunteer.user.displayName,
          type: z.enum(DAEE_VOLUNTEER_TYPES).parse(r.volunteer.type),
          gender,
          activeCount: own.length,
          current: own.some((a) => a.targetId === applicationId),
          allowed: daeeGenderAllowed(beneficiaryGender, gender),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'bn') || a.userId.localeCompare(b.userId));
  }

  /** 403 without the permission or for a volunteer, 404 outside its reach. */
  private async assertMay(
    principal: Principal,
    access: EffectiveAccess,
    applicationId: string,
  ): Promise<void> {
    // a volunteer may hold the permission by an assignment, and still gives no দায়ী
    if (principal.kind !== 'staff') {
      this.access.denied(principal.userId, DAEE_PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    await assertReachesApplication(this.access, principal, access, DAEE_PERMISSION, applicationId);
  }

  private async blocked(tx: Tx, volunteerId: string): Promise<boolean> {
    return (
      (await tx.blocklist.count({
        where: { subjectType: 'volunteer', subjectId: volunteerId, active: true },
      })) > 0
    );
  }
}

/**
 * Whether the reader may give the application's family a দায়ী now: an official whose
 * `daee.assign` reaches it, while the application is approved, on a template whose stages start
 * with the dawah classes.
 */
export async function mayAssignDaee(
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  application: { id: string; status: string; stageKeys: readonly string[] },
): Promise<boolean> {
  return (
    principal.kind === 'staff' &&
    DAEE_ASSIGNED_WHILE.includes(application.status) &&
    application.stageKeys.includes(TRAINING) &&
    (await reachesApplication(access, principal, effective, DAEE_PERMISSION, application.id))
  );
}
