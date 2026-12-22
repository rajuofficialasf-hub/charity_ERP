import { uuidv7 } from '@css/shared';
import { isoDateInDhaka } from '@css/shared/format';
import { type RevisitRequest, type VisitRecord, visitRecommendation } from '@css/shared';
import { holdsPermission } from '../access/scope.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { z } from 'zod';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import { VISITED_WORKFLOW } from '../access/scope.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import { isUniqueViolation } from '../core/db-errors.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { Replayable } from '../services/uploads.js';
import { assertReachesApplication, reachesApplication } from './callers.js';

/**
 * The states in which a visit is recorded: before the approval, from the moment the application
 * waits for its review.
 */
export const VISITED_WHILE = ['submitted', 'under_review', 'reviewed'];
export const VISIT_PERMISSION = 'site_verification.record';
/** The slot and kind of a visit's photos on its activity. */
/** The activity type a field visit is written as. */
export const VISIT_ACTIVITY = 'visit';
export const VISIT_PHOTO = 'visit_photo';
/** The permission of an application's final approval, which also asks for another visit. */
export const APPROVE_PERMISSION = 'application.approve';
/** The permission of the volunteer who decides a tree planting application with the visit. */
export const DECIDE_PERMISSION = 'site_verification.decide';
/** The states the direct decision leaves (the template's transitions under the decision). */
export const DECIDED_FROM = ['submitted', 'under_review'];

/** What a stored photo tells the visits: the file's kind and the record it links to. */
export interface VisitPhotoArrival {
  kind: string;
  entityType: string;
  entityId: string;
}

/** A refusal of the visit's own fields, by its path. */
const invalid = (path: string, code = 'validation.failed') =>
  new ApiError('validation.failed', 422, undefined, [{ path, code }]);

/**
 * The fields a visit of this workflow takes: on tree planting the photos that follow (at least
 * one) and, with an approval, the saplings recommended; elsewhere neither.
 */
function assertVisitFields(body: VisitRecord, treePlanting: boolean): void {
  if (!treePlanting) {
    if (body.recommendedUnits !== undefined) throw invalid('recommendedUnits');
    if (body.photoCount !== undefined) throw invalid('photoCount');
    return;
  }
  if (!body.photoCount) throw invalid('photoCount', 'validation.required');
  if (body.recommendation === 'approve' && body.recommendedUnits === undefined)
    throw invalid('recommendedUnits', 'validation.required');
  if (body.recommendation !== 'approve' && body.recommendedUnits !== undefined)
    throw invalid('recommendedUnits');
}

/** One field visit as the office reads it (contract `ApplicationVisit`). */
export const applicationVisitSchema = z.object({
  id: z.uuid(),
  applicationId: z.uuid(),
  activityId: z.uuid(),
  visitedBy: z.object({ id: z.uuid(), name: z.string() }),
  visitedOn: z.iso.date(),
  recordedAt: z.iso.datetime({ offset: true }),
  comment: z.string(),
  recommendation: visitRecommendation,
  /** On tree planting, the saplings a visit that recommends the approval recommends. */
  recommendedUnits: z.int().nullable(),
  /** The visit's photos, oldest first. */
  photos: z.array(z.uuid()),
});
export type ApplicationVisit = z.infer<typeof applicationVisitSchema>;

const VISIT_SELECT = {
  id: true,
  applicationId: true,
  activityId: true,
  verifiedOn: true,
  createdAt: true,
  comment: true,
  recommendation: true,
  recommendedUnits: true,
  verifiedByRef: { select: { id: true, displayName: true } },
} as const;

/**
 * The field visits of an application, oldest first, each with its photos. Only a visit recorded
 * through its activity is listed, which every visit of this module is.
 */
export async function visitsOf(db: Tx | PrismaService, applicationId: string) {
  const rows = await db.siteVerification.findMany({
    where: { applicationId, activityId: { not: null } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: VISIT_SELECT,
  });
  const activities = rows.map((r) => r.activityId!);
  const links = activities.length
    ? await db.fileLink.findMany({
        where: {
          entityType: 'activity',
          entityId: { in: activities },
          slot: VISIT_PHOTO,
          file: { kind: VISIT_PHOTO },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { entityId: true, fileId: true },
      })
    : [];
  return rows.map((r): ApplicationVisit => ({
    id: r.id,
    applicationId: r.applicationId,
    activityId: r.activityId!,
    visitedBy: { id: r.verifiedByRef.id, name: r.verifiedByRef.displayName },
    visitedOn: r.verifiedOn.toISOString().slice(0, 10),
    recordedAt: r.createdAt.toISOString(),
    comment: r.comment,
    recommendation: visitRecommendation.parse(r.recommendation),
    recommendedUnits: r.recommendedUnits,
    photos: links.filter((l) => l.entityId === r.activityId).map((l) => l.fileId),
  }));
}

/**
 * Whether the application has the visit its approval waits for: the newest visit made after the
 * office last asked for another one, which does not itself ask for another, with at least one of
 * its photos stored on the server. A caller that has read the time of that request passes it.
 */
export async function visitRecorded(
  db: Tx | PrismaService,
  applicationId: string,
  known?: { revisitRequestedAt: Date | null },
) {
  const application =
    known ??
    (await db.application.findUnique({
      where: { id: applicationId },
      select: { revisitRequestedAt: true },
    }));
  if (!application) return false;
  const recorded = await visitsRecorded(db, [
    { id: applicationId, revisitRequestedAt: application.revisitRequestedAt },
  ]);
  return recorded.has(applicationId);
}

/**
 * The applications among `applications` whose visit counts, read for all of them at once: the
 * newest visit of each after its last request for another visit, not asking to come again, with
 * a photo on the server.
 */
export async function visitsRecorded(
  db: Tx | PrismaService,
  applications: readonly { id: string; revisitRequestedAt: Date | null }[],
): Promise<Set<string>> {
  if (!applications.length) return new Set();
  const visits = await db.siteVerification.findMany({
    where: {
      activityId: { not: null },
      OR: applications.map((a) => ({
        applicationId: a.id,
        ...(a.revisitRequestedAt ? { createdAt: { gt: a.revisitRequestedAt } } : {}),
      })),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { applicationId: true, recommendation: true, activityId: true },
  });
  const newest = new Map<string, (typeof visits)[number]>();
  for (const v of visits) if (!newest.has(v.applicationId)) newest.set(v.applicationId, v);
  const counting = [...newest.values()].filter((v) => v.recommendation !== 'revisit');
  if (!counting.length) return new Set();
  const photographed = await db.fileLink.findMany({
    where: {
      entityType: 'activity',
      entityId: { in: counting.map((v) => v.activityId!) },
      slot: VISIT_PHOTO,
      file: { kind: VISIT_PHOTO },
    },
    distinct: ['entityId'],
    select: { entityId: true },
  });
  const withPhoto = new Set(photographed.map((l) => l.entityId));
  return new Set(counting.filter((v) => withPhoto.has(v.activityId!)).map((v) => v.applicationId));
}

/**
 * The field visit of an application under review: an official whose visit permission reaches the
 * application records what they found and recommends approving, rejecting or visiting again. The
 * visit is an activity of the project with its site verification, written together; the photos
 * follow as uploads to the activity. Only the office records or reads a visit.
 */
export class ApplicationVisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly events: ProjectEvents,
    private readonly engine?: WorkflowEngine,
  ) {}

  /**
   * The office asks for another visit of a tree planting application before deciding it: the
   * comment says what to look at, the application's volunteer is told, and no approval passes
   * until a visit is recorded after this request. A holder of the approval on the application
   * asks it, under If-Match.
   */
  async requestRevisit(
    principal: Principal,
    applicationId: string,
    body: RevisitRequest,
    ifMatch: string | undefined,
  ): Promise<void> {
    const actor = principal.userId;
    if (principal.kind !== 'staff') {
      this.access.denied(actor, APPROVE_PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const access = await this.access.load(actor);
    await assertReachesApplication(
      this.access,
      principal,
      access,
      APPROVE_PERMISSION,
      applicationId,
    );
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<
        { status: string; updated_at: Date; revisit_comment: string | null }[]
      >`
        SELECT status, updated_at, revisit_comment FROM applications
         WHERE id = ${applicationId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!locked) throw new ApiError('permission.not_found', 404);
      const row = await tx.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: {
          projectId: true,
          project: { select: { workflowDefinition: { select: { key: true } } } },
          ownerVolunteer: { select: { userId: true } },
        },
      });
      if (row.project.workflowDefinition.key !== VISITED_WORKFLOW)
        throw new ApiError('workflow.transition_not_allowed', 409);
      // another visit is asked in the states a visit is taken in: before the approval
      if (!VISITED_WHILE.includes(locked.status))
        throw new ApiError('application.not_editable', 409);
      assertIfMatch(ifMatch, locked.updated_at);
      const now = this.clock.now();
      await tx.application.update({
        where: { id: applicationId },
        data: {
          revisitRequestedAt: now,
          revisitRequestedBy: actor,
          revisitComment: body.comment,
          updatedAt: now,
          updatedBy: actor,
        },
      });
      await this.audit.record(tx, {
        action: 'application.revisit_requested',
        entityType: 'application',
        entityId: applicationId,
        old: locked.revisit_comment === null ? null : { comment: locked.revisit_comment },
        new: { status: locked.status, comment: body.comment },
      });
      if (row.ownerVolunteer)
        await this.events.visitRequested(tx, {
          projectId: row.projectId,
          userId: row.ownerVolunteer.userId,
          about: `${applicationId}:${now.toISOString()}`,
          actorId: actor,
        });
    });
  }

  /**
   * `madeAt` is when a visit taken without network was made on the site, on the server's clock; a
   * visit dates from it, so one made before the office asked for another visit never counts as
   * the visit that request waits for.
   */
  async record(
    principal: Principal,
    applicationId: string,
    body: VisitRecord,
    madeAt?: Date,
  ): Promise<Replayable<ApplicationVisit>> {
    const actor = principal.userId;
    const access = await this.access.load(actor);
    const target = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { project: { select: { workflowDefinition: { select: { key: true } } } } },
    });
    const treePlanting = target?.project.workflowDefinition.key === VISITED_WORKFLOW;
    // a volunteer visits only a tree planting application given to them; one who holds the
    // permission on another project by an assignment still records no visit there
    if (principal.kind !== 'staff' && !treePlanting) {
      this.access.denied(actor, VISIT_PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    await assertReachesApplication(this.access, principal, access, VISIT_PERMISSION, applicationId);
    assertVisitFields(body, treePlanting);
    const earlier = await this.earlier(principal, applicationId, body.clientUuid);
    if (earlier) return { value: earlier, replay: true };
    // the application's own volunteer who holds the direct decision decides with the visit; an
    // official's visit only records, the office decides through the approval
    const mayDecide =
      treePlanting &&
      principal.kind !== 'staff' &&
      body.recommendation !== 'revisit' &&
      holdsPermission(DECIDE_PERMISSION, access.grants) &&
      (await reachesApplication(this.access, principal, access, DECIDE_PERMISSION, applicationId));
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<{ status: string; project_id: string }[]>`
          SELECT status, project_id FROM applications
           WHERE id = ${applicationId}::uuid AND deleted_at IS NULL FOR UPDATE`;
        if (!locked) throw new ApiError('permission.not_found', 404);
        if (!VISITED_WHILE.includes(locked.status))
          throw new ApiError('application.not_editable', 409);
        // a reviewed application waits for the office's approval: the visit there only records
        const decides = mayDecide && DECIDED_FROM.includes(locked.status);
        const clock = this.clock.now();
        const now = madeAt && madeAt < clock ? madeAt : clock;
        const activityId = uuidv7();
        await tx.activity.create({
          data: {
            id: activityId,
            projectId: locked.project_id,
            applicationId,
            type: VISIT_ACTIVITY,
            status: 'done',
            doneBy: actor,
            doneAt: now,
            comment: body.comment,
            clientUuid: body.clientUuid,
            photosExpected: body.photoCount ?? null,
            createdBy: actor,
            updatedBy: actor,
          },
        });
        const visitId = uuidv7();
        await tx.siteVerification.create({
          data: {
            id: visitId,
            applicationId,
            verifiedBy: actor,
            verifiedOn: new Date(`${isoDateInDhaka(now)}T00:00:00Z`),
            comment: body.comment,
            recommendation: body.recommendation,
            recommendedUnits: body.recommendedUnits ?? null,
            directDecision: decides,
            activityId,
            createdAt: now,
            createdBy: actor,
            updatedAt: now,
            updatedBy: actor,
          },
        });
        // the office's timeline lists the visit with its comment; the state stays as it is
        await this.audit.record(tx, {
          action: 'application.visit_recorded',
          entityType: 'application',
          entityId: applicationId,
          new: {
            status: locked.status,
            visitId,
            activityId,
            recommendation: body.recommendation,
            comment: body.comment,
            ...(body.recommendedUnits ? { recommendedUnits: body.recommendedUnits } : {}),
            ...(decides ? { directDecision: true } : {}),
          },
          clientUuid: body.clientUuid,
        });
        return visitId;
      });
      const [made] = (await visitsOf(this.prisma, applicationId)).filter((v) => v.id === id);
      return { value: made!, replay: false };
    } catch (error) {
      // the same visit sent twice at once: the second answers the first
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.earlier(principal, applicationId, body.clientUuid);
      if (!raced) throw error;
      return { value: raced, replay: true };
    }
  }

  /**
   * A stored photo of a visit may be the last one a volunteer's direct decision waited for: once
   * the photos the visit announced are on the server, the visit approves the application with the
   * saplings it recommends, or rejects it with its comment as the reason, as the volunteer who
   * made it. The decision is applied once, while the application still waits for it and the visit
   * is its newest; a move its guards refuse leaves the application where it was and never fails
   * the photo. Runs in the upload's transaction.
   */
  async photoArrived(tx: Tx, principal: Principal, photo: VisitPhotoArrival): Promise<void> {
    if (photo.kind !== VISIT_PHOTO || photo.entityType !== 'activity' || !this.engine) return;
    const visit = await tx.siteVerification.findFirst({
      where: { activityId: photo.entityId, directDecision: true },
      select: {
        id: true,
        applicationId: true,
        recommendation: true,
        recommendedUnits: true,
        comment: true,
        activity: { select: { photosExpected: true } },
      },
    });
    if (!visit || visit.recommendation === 'revisit') return;
    await tx.$queryRaw`SELECT id FROM applications WHERE id = ${visit.applicationId}::uuid FOR UPDATE`;
    const stored = await tx.fileLink.count({
      where: { entityType: 'activity', entityId: photo.entityId, slot: VISIT_PHOTO },
    });
    if (stored < (visit.activity?.photosExpected ?? 1)) return;
    const application = await tx.application.findUnique({
      where: { id: visit.applicationId },
      select: { status: true },
    });
    if (!application || !DECIDED_FROM.includes(application.status)) return;
    const newest = await tx.siteVerification.findFirst({
      where: { applicationId: visit.applicationId, activityId: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (newest?.id !== visit.id) return;
    const approve = visit.recommendation === 'approve';
    await tx.$executeRaw`SAVEPOINT visit_decision`;
    try {
      await this.engine.move(
        tx,
        principal,
        visit.applicationId,
        approve
          ? { name: 'approve_from_visit', from: DECIDED_FROM, to: 'approved', texts: 'none' }
          : { name: 'reject_from_visit', from: DECIDED_FROM, to: 'rejected', texts: 'reason' },
        approve ? {} : { reason: visit.comment },
        approve ? { beforeApply: async () => ({ approvedUnits: visit.recommendedUnits }) } : {},
      );
      await tx.$executeRaw`RELEASE SAVEPOINT visit_decision`;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // the decision waits for the office: the visit and its photo stay as they are, and the
      // audit log keeps why the visit did not decide
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT visit_decision`;
      await this.audit.record(tx, {
        action: 'application.visit_decision_refused',
        entityType: 'application',
        entityId: visit.applicationId,
        old: { status: application.status },
        new: { status: application.status, visitId: visit.id, code: error.code },
      });
    }
  }

  /**
   * The visit an earlier request with this client id recorded, when it is this caller's visit of
   * this application; a client id used for anything else is refused.
   */
  private async earlier(
    principal: Principal,
    applicationId: string,
    clientUuid: string,
  ): Promise<ApplicationVisit | null> {
    const activity = await this.prisma.activity.findUnique({
      where: { clientUuid },
      select: { id: true, type: true, applicationId: true, doneBy: true },
    });
    if (!activity) return null;
    if (
      activity.type !== VISIT_ACTIVITY ||
      activity.applicationId !== applicationId ||
      activity.doneBy !== principal.userId
    )
      throw new ApiError('validation.failed', 422, undefined, [
        { path: 'clientUuid', code: 'validation.failed' },
      ]);
    const visits = await visitsOf(this.prisma, applicationId);
    return visits.find((v) => v.activityId === activity.id) ?? null;
  }
}
