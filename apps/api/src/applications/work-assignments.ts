import { uuidv7 } from '@css/shared';
import { HOUSE_WORKER_KINDS, type HouseWorkerKind } from '@css/shared/construction';
import { z } from 'zod';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import { dhakaDate } from '../core/dhaka-day.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';

/** A person who holds the work of an application now (contract `ApplicationWorker`). */
export const applicationWorkerSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  /** The day the person took the application. */
  since: z.iso.date(),
});
export type ApplicationWorker = z.infer<typeof applicationWorkerSchema>;

const active = (applicationId: string, kind: HouseWorkerKind) => ({
  targetType: 'application',
  targetId: applicationId,
  kind,
  activeTo: null,
});

/** Who holds that kind of work on an application now, or null before one is given. */
export async function workerOf(
  db: Tx | PrismaService,
  applicationId: string,
  kind: HouseWorkerKind,
): Promise<ApplicationWorker | null> {
  const row = await db.workAssignment.findFirst({
    where: active(applicationId, kind),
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

/**
 * Gives an application's work of one kind to a person: the earlier holder's assignment ends that
 * day and the new one starts. The same person again changes nothing. The caller holds the
 * application's row lock, so one person holds each kind.
 */
export async function giveWork(
  tx: Tx,
  input: {
    projectId: string;
    applicationId: string;
    kind: HouseWorkerKind;
    userId: string;
    actorId: string;
    now: Date;
  },
): Promise<{ previousUserId: string | null; changed: boolean }> {
  const { now, actorId } = input;
  const earlier = await tx.workAssignment.findMany({
    where: active(input.applicationId, input.kind),
    select: { id: true, assigneeUserId: true },
  });
  const previousUserId = earlier[0]?.assigneeUserId ?? null;
  if (earlier.length === 1 && previousUserId === input.userId)
    return { previousUserId, changed: false };
  if (earlier.length)
    await tx.workAssignment.updateMany({
      where: { id: { in: earlier.map((e) => e.id) } },
      data: {
        activeTo: new Date(`${dhakaDate(now)}T00:00:00Z`),
        updatedAt: now,
        updatedBy: actorId,
      },
    });
  // written in SQL: the row's generated list column takes no value, which Prisma would send
  await tx.$executeRaw`
    INSERT INTO work_assignments (id, project_id, assignee_user_id, kind, target_type,
                                  target_id, active_from, created_at, created_by, updated_at,
                                  updated_by)
    VALUES (${uuidv7()}::uuid, ${input.projectId}::uuid, ${input.userId}::uuid, ${input.kind},
            'application', ${input.applicationId}::uuid, ${dhakaDate(now)}::date, ${now},
            ${actorId}::uuid, ${now}, ${actorId}::uuid)`;
  return { previousUserId, changed: true };
}

/**
 * Ends the work a volunteer holds on a project's applications, of one kind or of every kind, so
 * an application whose person no longer works there shows that it lacks one. Returns how many
 * applications lost their person.
 */
export async function endWork(
  tx: Tx,
  input: {
    projectId: string;
    userId: string;
    kind?: HouseWorkerKind;
    actorId: string;
    now: Date;
  },
): Promise<number> {
  const { count } = await tx.workAssignment.updateMany({
    where: {
      projectId: input.projectId,
      assigneeUserId: input.userId,
      targetType: 'application',
      kind: input.kind ?? { in: [...HOUSE_WORKER_KINDS] },
      activeTo: null,
    },
    data: {
      activeTo: new Date(`${dhakaDate(input.now)}T00:00:00Z`),
      updatedAt: input.now,
      updatedBy: input.actorId,
    },
  });
  return count;
}

/** A place as its division and its district. */
export interface PlaceOnProject {
  divisionId: string;
  districtId: string;
}

/**
 * The project's area a place lies in, as a volunteer's assignment stores it: the district where
 * that district is one of the project's areas, the division otherwise.
 */
export const projectAreaIn = (areaIds: readonly string[]) => {
  const areas = new Set(areaIds);
  return (place: PlaceOnProject): string =>
    areas.has(place.districtId) ? place.districtId : place.divisionId;
};

/**
 * The areas whose volunteers serve a place on a project: its district where that district is one
 * of the project's areas, and its division where the division is one (a division covers its
 * districts, so a volunteer assigned on it before one of them became an area too keeps that
 * work); the division alone when neither is. An application is given only to a volunteer whose
 * assignment is stored on one of them, so a project whose areas are districts matches its people
 * as well as one whose areas are divisions.
 */
export async function projectAreaOf(
  db: Tx | PrismaService,
  projectId: string,
): Promise<(place: PlaceOnProject) => string[]> {
  const rows = await db.projectArea.findMany({
    where: { projectId },
    select: { locationId: true },
  });
  return servingAreasIn(rows.map((a) => a.locationId));
}

/** The same rule over the project's area ids already read. */
export const servingAreasIn = (areaIds: readonly string[]) => {
  const areas = new Set(areaIds);
  return (place: PlaceOnProject): string[] => {
    const serving = [place.districtId, place.divisionId].filter((id) => areas.has(id));
    return serving.length ? serving : [place.divisionId];
  };
};

/** The area of an application on its project: its region is the division of its address. */
export const applicationPlace = (application: {
  regionLocationId: string;
  districtId: string;
}): PlaceOnProject => ({
  divisionId: application.regionLocationId,
  districtId: application.districtId,
});

/**
 * The volunteers working on a project in a region, or in one of several, or anywhere on it: their
 * rules accepted, their work not ended, their account active. The blocklist is checked apart.
 */
export const workingIn = (
  projectId: string,
  regionLocationId: string | { in: string[] } | undefined,
  userId?: string,
) => ({
  ...WORKING_ASSIGNMENT,
  projectId,
  ...(regionLocationId === undefined ? {} : { regionLocationId }),
  volunteer: { user: { state: 'active' }, ...(userId ? { userId } : {}) },
});

/** Those of the volunteers who are on the active blocklist. */
export async function blockedAmong(
  db: Tx | PrismaService,
  volunteerIds: readonly string[],
): Promise<Set<string>> {
  const rows = await db.blocklist.findMany({
    where: { subjectType: 'volunteer', subjectId: { in: [...volunteerIds] }, active: true },
    select: { subjectId: true },
  });
  return new Set(rows.map((r) => r.subjectId));
}
