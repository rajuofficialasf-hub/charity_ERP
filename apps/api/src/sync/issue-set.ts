import { photoSource } from '@css/shared';
import { STAGED_WORKFLOWS } from '@css/shared/construction';
import { ISSUE_PHOTO } from '@css/shared/issues';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { applicationWhere, holdsPermission } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { projectPhotoSource } from '../files/flags.js';
import { HOLDING_STATES } from '../services/budget-ledger.js';
import { ISSUE_RAISE_PERMISSION, type IssuesService } from '../services/issues.js';

/** What telling a problem of one project needs on the phone. */
export const issueSetView = z.object({
  projectId: z.uuid(),
  photoSource,
  /** The types an issue of the project may carry. */
  types: z.array(
    z.object({ code: z.string(), label: z.object({ bn: z.string(), en: z.string() }) }),
  ),
  /**
   * The houses the volunteer may tell a problem of: the number, and the person's name only where
   * the volunteer may open the application.
   */
  houses: z.array(
    z.object({
      applicationId: z.uuid(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
    }),
  ),
});
export type SnapshotIssues = z.infer<typeof issueSetView>;

/**
 * The projects whose issue log the volunteer may write to now, each with its types and the
 * approved houses inside the reach of that right, so a problem is told on the site without
 * network. The issues themselves are read online.
 */
export async function issueSets(
  {
    prisma,
    access,
    issues,
  }: { prisma: PrismaService; access: AccessService; issues: IssuesService },
  principal: Principal,
  effective: EffectiveAccess,
  projectIds: readonly string[],
): Promise<SnapshotIssues[]> {
  if (!projectIds.length || !holdsPermission(ISSUE_RAISE_PERMISSION, effective.grants)) return [];
  const open = (
    await Promise.all(
      projectIds.map(async (projectId) => ({
        projectId,
        types: await issues.typesToRaise(principal, projectId),
      })),
    )
  ).flatMap(({ projectId, types }) => (types ? [{ projectId, types }] : []));
  if (!open.length) return [];
  const scope = await access.scopeFor(principal, effective, ISSUE_RAISE_PERMISSION, 'application');
  const houses = await prisma.application.findMany({
    where: {
      AND: [
        applicationWhere(scope),
        {
          projectId: { in: open.map((p) => p.projectId) },
          deletedAt: null,
          status: { in: HOLDING_STATES },
          project: { workflowDefinition: { key: { in: [...STAGED_WORKFLOWS] } } },
        },
      ],
    },
    orderBy: { id: 'asc' },
    select: { id: true, projectId: true, appNo: true, beneficiary: { select: { name: true } } },
  });
  const named = new Set(
    houses.length && holdsPermission('application.view', effective.grants)
      ? (
          await prisma.application.findMany({
            where: {
              AND: [
                { id: { in: houses.map((h) => h.id) } },
                applicationWhere(
                  await access.scopeFor(principal, effective, 'application.view', 'application'),
                ),
              ],
            },
            select: { id: true },
          })
        ).map((a) => a.id)
      : [],
  );
  return Promise.all(
    open.map(async ({ projectId, types }) => ({
      projectId,
      photoSource: (await projectPhotoSource(prisma, projectId, ISSUE_PHOTO)) ?? 'camera_only',
      types,
      houses: houses
        .filter((h) => h.projectId === projectId)
        .map((h) => ({
          applicationId: h.id,
          appNo: h.appNo,
          beneficiaryName: named.has(h.id) ? (h.beneficiary?.name ?? null) : null,
        })),
    })),
  );
}
