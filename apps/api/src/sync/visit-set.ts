import { photoSource } from '@css/shared';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { applicationWhere, holdsPermission, VISITED_WORKFLOW } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import {
  DECIDE_PERMISSION,
  DECIDED_FROM,
  VISIT_PERMISSION,
  VISIT_PHOTO,
  VISITED_WHILE,
  visitRecorded,
} from '../applications/visits.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { projectPhotoSource } from '../files/flags.js';

/**
 * A tree planting application waiting for the volunteer's visit, named by what finding the place
 * needs: the number, the person's name, mobile and village, the kind and the saplings asked, and
 * the office's comment when it asked for another visit. No identity number travels.
 */
const visitOnPhone = z.object({
  applicationId: z.uuid(),
  appNo: z.string().nullable(),
  status: z.string(),
  beneficiaryName: z.string().nullable(),
  mobile: z.string().nullable(),
  village: z.string().nullable(),
  kindCode: z.string().nullable(),
  requestedUnits: z.int().nullable(),
  /** The office's reason for another visit, while that request waits for a new visit. */
  revisitComment: z.string().nullable(),
  /** A visit that counts is on the server: the decision is the office's now. */
  visited: z.boolean(),
  /** The volunteer's visit decides the application by itself (the direct decision is theirs). */
  decides: z.boolean(),
});

/** What the visits of one tree planting project need on the phone. */
export const visitSetView = z.object({
  projectId: z.uuid(),
  photoSource,
  applications: z.array(visitOnPhone),
});
export type SnapshotVisits = z.infer<typeof visitSetView>;

/**
 * The tree planting applications given to the volunteer that still wait for their approval, on
 * each project they work on, inside the scope a visit needs, so the visit is recorded on the site
 * without network. An application moved to another volunteer leaves the set with the next pull.
 */
export async function visitSets(
  { prisma, access }: { prisma: PrismaService; access: AccessService },
  principal: Principal,
  effective: EffectiveAccess,
  projectIds: readonly string[],
): Promise<SnapshotVisits[]> {
  if (!projectIds.length || !holdsPermission(VISIT_PERMISSION, effective.grants)) return [];
  const scope = await access.scopeFor(principal, effective, VISIT_PERMISSION, 'application');
  const rows = await prisma.application.findMany({
    where: {
      AND: [
        applicationWhere(scope),
        {
          projectId: { in: [...projectIds] },
          deletedAt: null,
          status: { in: VISITED_WHILE },
          ownerVolunteer: { userId: principal.userId },
          project: { workflowDefinition: { key: VISITED_WORKFLOW } },
        },
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      projectId: true,
      appNo: true,
      status: true,
      kindCode: true,
      requestedUnits: true,
      revisitRequestedAt: true,
      revisitComment: true,
      beneficiary: { select: { name: true, mobile: true, village: true } },
    },
  });
  if (!rows.length) return [];
  const deciding = await decidingIds(
    { prisma, access },
    principal,
    effective,
    rows.filter((r) => DECIDED_FROM.includes(r.status)).map((r) => r.id),
  );
  const byProject = new Map<string, (typeof rows)[number][]>();
  for (const row of rows)
    byProject.set(row.projectId, [...(byProject.get(row.projectId) ?? []), row]);
  return Promise.all(
    [...byProject].map(async ([projectId, list]) => ({
      projectId,
      photoSource: (await projectPhotoSource(prisma, projectId, VISIT_PHOTO)) ?? 'camera_only',
      applications: await Promise.all(
        list.map(async (row) => {
          const visited = await visitRecorded(prisma, row.id, row);
          return {
            applicationId: row.id,
            appNo: row.appNo,
            status: row.status,
            beneficiaryName: row.beneficiary?.name ?? null,
            mobile: row.beneficiary?.mobile ?? null,
            village: row.beneficiary?.village ?? null,
            kindCode: row.kindCode,
            requestedUnits: row.requestedUnits,
            revisitComment: row.revisitRequestedAt && !visited ? row.revisitComment : null,
            visited,
            decides: deciding.has(row.id),
          };
        }),
      ),
    })),
  );
}

/**
 * The applications among `ids` whose visit decides by itself: the volunteer holds the direct
 * decision on them, as a visit sent now would find it.
 */
async function decidingIds(
  { prisma, access }: { prisma: PrismaService; access: AccessService },
  principal: Principal,
  effective: EffectiveAccess,
  ids: readonly string[],
): Promise<Set<string>> {
  if (!ids.length || !holdsPermission(DECIDE_PERMISSION, effective.grants)) return new Set();
  const scope = await access.scopeFor(principal, effective, DECIDE_PERMISSION, 'application');
  const rows = await prisma.application.findMany({
    where: { AND: [applicationWhere(scope), { id: { in: [...ids] } }] },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}
