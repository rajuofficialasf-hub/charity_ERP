import { uuidv7 } from '@css/shared';
import { isoDateInDhaka } from '@css/shared/format';
import { type VisitRecord, visitRecommendation } from '@css/shared';
import { z } from 'zod';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolation } from '../core/db-errors.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import type { Replayable } from '../services/uploads.js';
import { assertReachesApplication } from './callers.js';

/** The states in which an official visits the person: while the application is reviewed. */
export const VISITED_WHILE = ['under_review', 'reviewed'];
export const VISIT_PERMISSION = 'site_verification.record';
/** The slot and kind of a visit's photos on its activity. */
/** The activity type a field visit is written as. */
export const VISIT_ACTIVITY = 'visit';
export const VISIT_PHOTO = 'visit_photo';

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
    photos: links.filter((l) => l.entityId === r.activityId).map((l) => l.fileId),
  }));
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
  ) {}

  async record(
    principal: Principal,
    applicationId: string,
    body: VisitRecord,
  ): Promise<Replayable<ApplicationVisit>> {
    const actor = principal.userId;
    // a volunteer may hold the permission by an assignment, and still records no visit
    if (principal.kind !== 'staff') {
      this.access.denied(actor, VISIT_PERMISSION, 'application');
      throw new ApiError('permission.denied', 403);
    }
    const access = await this.access.load(actor);
    await assertReachesApplication(this.access, principal, access, VISIT_PERMISSION, applicationId);
    const earlier = await this.earlier(principal, applicationId, body.clientUuid);
    if (earlier) return { value: earlier, replay: true };
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<{ status: string; project_id: string }[]>`
          SELECT status, project_id FROM applications
           WHERE id = ${applicationId}::uuid AND deleted_at IS NULL FOR UPDATE`;
        if (!locked) throw new ApiError('permission.not_found', 404);
        if (!VISITED_WHILE.includes(locked.status))
          throw new ApiError('application.not_editable', 409);
        const now = this.clock.now();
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
