import { photoSource } from '@css/shared';
import { HOUSE_WORKER_KINDS, houseProgress, STAGE_STATUSES } from '@css/shared/construction';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { applicationWhere, HOUSE_CONSTRUCTION_WORKFLOW, holdsPermission } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import {
  CONSTRUCTION_ACTIVITY,
  CONSTRUCTION_PHOTO,
  PROGRESS_PERMISSION,
  progressOutcome,
  stagesOf,
} from '../applications/construction-state.js';
import { HOUSE_STATES } from '../applications/house-workers.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { projectPhotoSource } from '../files/flags.js';
import type { IssuesService } from '../services/issues.js';

const uuid = z.uuid();
const bilingual = z.object({ bn: z.string(), en: z.string() });
const named = z.array(z.object({ code: z.string(), label: bilingual }));

/** A house the volunteer looks after, named only by its number, the person and the village. */
const houseOnPhone = z.object({
  applicationId: uuid,
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  village: z.string().nullable(),
  /** Whoever receives the house in its owner's place, once the office decided it. */
  receiverName: z.string().nullable(),
  status: z.string(),
  stages: z.array(z.object({ key: z.string(), status: z.enum(STAGE_STATUSES) })),
  /** The stage the house stands at; null once every stage is done. */
  currentStage: z.string().nullable(),
  /** Whether an update may be written: the work goes on and both its people are there. */
  mayRecord: z.boolean(),
  /** An earlier stuck update's issue is open, so the next one needs to tell no problem. */
  stuckIssueOpen: z.boolean(),
  /** The latest update that counts, whoever wrote it. */
  lastUpdate: z
    .object({
      id: uuid,
      stage: z.string(),
      outcome: z.string(),
      on: z.string(),
      /** The volunteer's own, which they may take back on its day. */
      own: z.boolean(),
    })
    .nullable(),
});

/** What the construction screen of one project needs on the phone. */
export const constructionView = z.object({
  projectId: uuid,
  photoSource,
  stages: z.array(z.object({ key: z.string(), label: bilingual })),
  /** The types a stuck stage's problem may carry; none while the issue log is off. */
  issueTypes: named,
  houses: z.array(houseOnPhone),
});
export type SnapshotConstruction = z.infer<typeof constructionView>;

/**
 * The houses a paid volunteer looks after on each of their construction projects, with the stage
 * each stands at, for a volunteer who may write progress and inside the scope the update would
 * need. Nothing of the family travels beyond the person's name and the village, and the name of
 * whoever receives the house in the owner's place.
 */
export async function constructionSets(
  {
    prisma,
    access,
    issues,
  }: { prisma: PrismaService; access: AccessService; issues: IssuesService },
  principal: Principal,
  effective: EffectiveAccess,
  projectIds: readonly string[],
): Promise<SnapshotConstruction[]> {
  if (!projectIds.length || !holdsPermission(PROGRESS_PERMISSION, effective.grants)) return [];
  const held = await prisma.workAssignment.findMany({
    where: {
      projectId: { in: [...projectIds] },
      assigneeUserId: principal.userId,
      targetType: 'application',
      kind: 'paid_volunteer',
      activeTo: null,
    },
    select: { targetId: true },
  });
  if (!held.length) return [];
  const scope = await access.scopeFor(principal, effective, PROGRESS_PERMISSION, 'application');
  const houses = await prisma.application.findMany({
    where: {
      AND: [
        applicationWhere(scope),
        {
          id: { in: held.map((w) => w.targetId) },
          status: { in: HOUSE_STATES },
          project: { workflowDefinition: { key: HOUSE_CONSTRUCTION_WORKFLOW } },
        },
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      projectId: true,
      appNo: true,
      status: true,
      project: { select: { status: true } },
      beneficiary: { select: { name: true, village: true } },
    },
  });
  if (!houses.length) return [];
  const ids = houses.map((h) => h.id);
  const [updates, people, decisions] = await Promise.all([
    prisma.activity.findMany({
      where: { applicationId: { in: ids }, type: CONSTRUCTION_ACTIVITY, stage: { not: null } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        applicationId: true,
        stage: true,
        outcome: true,
        doneAt: true,
        doneOn: true,
        doneBy: true,
        withdrawnAt: true,
        clientUuid: true,
      },
    }),
    prisma.workAssignment.groupBy({
      by: ['targetId'],
      where: {
        targetType: 'application',
        targetId: { in: ids },
        kind: { in: [...HOUSE_WORKER_KINDS] },
        activeTo: null,
      },
      _count: { _all: true },
    }),
    prisma.constructionSuccession.findMany({
      where: { applicationId: { in: ids } },
      orderBy: { id: 'asc' },
      select: { applicationId: true, receiverName: true },
    }),
  ]);
  // the newest decision of a house stands
  const receivers = new Map(decisions.map((d) => [d.applicationId, d.receiverName]));
  // an issue raised by a stuck update carries the update's own phone id
  const stuck = updates.flatMap((u) =>
    u.outcome === 'blocked' && u.clientUuid ? [u.clientUuid] : [],
  );
  const open = new Set(
    stuck.length
      ? (
          await prisma.issue.findMany({
            where: { clientUuid: { in: stuck }, status: { not: 'resolved' } },
            select: { applicationId: true },
          })
        ).map((i) => i.applicationId)
      : [],
  );
  return Promise.all(
    [...new Set(houses.map((h) => h.projectId))].map(async (projectId) => {
      const [stages, source, issueTypes] = await Promise.all([
        stagesOf(prisma, projectId),
        projectPhotoSource(prisma, projectId, CONSTRUCTION_PHOTO),
        issues.typesOffered(projectId),
      ]);
      const keys = stages.map((s) => s.key);
      return {
        projectId,
        photoSource: source ?? 'camera_only',
        stages: stages.map((s) => ({ key: s.key, label: s.label })),
        issueTypes,
        houses: houses
          .filter((h) => h.projectId === projectId)
          .map((h) => {
            const standing = updates.filter((u) => u.applicationId === h.id && !u.withdrawnAt);
            const progress = houseProgress(
              keys,
              standing.map((u) => ({
                id: u.id,
                stage: u.stage!,
                outcome: progressOutcome(u.outcome),
                at: u.doneAt,
              })),
            );
            const last = standing.at(-1);
            const staffed =
              people.find((p) => p.targetId === h.id)?._count._all === HOUSE_WORKER_KINDS.length;
            return {
              applicationId: h.id,
              appNo: h.appNo,
              beneficiaryName: h.beneficiary?.name ?? null,
              village: h.beneficiary?.village ?? null,
              receiverName: receivers.get(h.id) ?? null,
              status: h.status,
              stages: progress.stages.map((s) => ({ key: s.key, status: s.status })),
              currentStage: progress.current,
              mayRecord:
                h.status === 'implementation' &&
                h.project.status === 'active' &&
                staffed &&
                progress.current !== null,
              stuckIssueOpen: open.has(h.id),
              lastUpdate: last
                ? {
                    id: last.id,
                    stage: last.stage!,
                    outcome: progressOutcome(last.outcome),
                    on: last.doneOn!.toISOString().slice(0, 10),
                    own: last.doneBy === principal.userId,
                  }
                : null,
            };
          }),
      };
    }),
  );
}
