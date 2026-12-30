import { photoSource } from '@css/shared';
import { ADVANCE_VOUCHER_WORKFLOW } from '@css/shared/expenses';
import {
  houseProgress,
  OWNER_WORKFLOWS,
  STAGE_STATUSES,
  STAGED_WORKFLOWS,
  stagedWork,
} from '@css/shared/construction';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { applicationWhere, holdsPermission } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import {
  CONSTRUCTION_ACTIVITY,
  CONSTRUCTION_PHOTO,
  PROGRESS_PERMISSION,
  progressOutcome,
  stagesOf,
} from '../applications/construction-state.js';
import { evidenceToResend } from '../applications/evidence.js';
import { HOUSE_STATES } from '../applications/house-workers.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { projectPhotoSource } from '../files/flags.js';
import type { IssuesService } from '../services/issues.js';
import { type PaidAheadOf, paidAheadOf } from '../services/project-account.js';

const uuid = z.uuid();
const bilingual = z.object({ bn: z.string(), en: z.string() });
const named = z.array(z.object({ code: z.string(), label: bilingual }));

/**
 * A house or a tube well the volunteer looks after, named only by its number, the person and the
 * village.
 */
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
  /**
   * Whether an update may be written: the work goes on, and a house has both its people, a tube
   * well its first advance.
   */
  mayRecord: z.boolean(),
  /** An earlier stuck update's issue is open, so the next one needs to tell no problem. */
  stuckIssueOpen: z.boolean(),
  /**
   * A tube well's money, the volunteer's own: the advances sent, the vouchers sent and not sent
   * back, what of the returned money is still to give back, and whether a voucher was sent back
   * to give again; null for a house.
   */
  money: z
    .object({
      advances: z.string(),
      vouchers: z.string(),
      outstanding: z.string(),
      returned: z.boolean(),
    })
    .nullable(),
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

/** The few figures of a tube well's money the volunteer's phone shows; null for a house. */
const tubeWellMoney = (m: PaidAheadOf | undefined, returned: boolean) =>
  m
    ? { advances: m.advances, vouchers: m.vouchersSubmitted, outstanding: m.outstanding, returned }
    : null;

/** What the construction screen of one project needs on the phone. */
export const constructionView = z.object({
  projectId: uuid,
  /** The workflow of the staged work: a house's or a tube well's, by which the phone speaks. */
  stagedWork: z.enum(STAGED_WORKFLOWS),
  photoSource,
  stages: z.array(z.object({ key: z.string(), label: bilingual })),
  /** The types a stuck stage's problem may carry; none while the issue log is off. */
  issueTypes: named,
  houses: z.array(houseOnPhone),
});
export type SnapshotConstruction = z.infer<typeof constructionView>;

/**
 * The houses and tube wells a paid volunteer looks after on each of their projects, and the tube
 * wells a volunteer holds themselves, with the stage each stands at, for a volunteer who may write
 * progress and inside the scope the update would need. Nothing of the family travels beyond the person's name and the village, and the name of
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
  const scope = await access.scopeFor(principal, effective, PROGRESS_PERMISSION, 'application');
  const houses = await prisma.application.findMany({
    where: {
      AND: [
        applicationWhere(scope),
        { projectId: { in: [...projectIds] }, deletedAt: null },
        {
          OR: [
            { status: { in: HOUSE_STATES } },
            // a tube well closed as not installed, kept below while its money is still out
            {
              status: 'closed',
              approvedAt: { not: null },
              project: { workflowDefinition: { key: ADVANCE_VOUCHER_WORKFLOW } },
            },
          ],
        },
        {
          OR: [
            {
              id: { in: held.map((w) => w.targetId) },
              project: { workflowDefinition: { key: { in: [...STAGED_WORKFLOWS] } } },
            },
            {
              ownerVolunteer: { userId: principal.userId },
              project: { workflowDefinition: { key: { in: [...OWNER_WORKFLOWS] } } },
            },
          ],
        },
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      projectId: true,
      appNo: true,
      status: true,
      stage: true,
      project: { select: { status: true, workflowDefinition: { select: { key: true } } } },
      beneficiary: { select: { name: true, village: true } },
    },
  });
  if (!houses.length) return [];
  const ids = houses.map((h) => h.id);
  const paidAhead = houses.flatMap((h) =>
    h.project.workflowDefinition.key === ADVANCE_VOUCHER_WORKFLOW ? [h.id] : [],
  );
  const [updates, people, decisions, money, resend] = await Promise.all([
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
    prisma.workAssignment.findMany({
      where: { targetType: 'application', targetId: { in: ids }, activeTo: null },
      select: { targetId: true, kind: true },
    }),
    prisma.constructionSuccession.findMany({
      where: { applicationId: { in: ids } },
      orderBy: { id: 'asc' },
      select: { applicationId: true, receiverName: true },
    }),
    paidAheadOf(prisma, paidAhead),
    evidenceToResend(prisma, paidAhead),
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
  // a closed tube well stays on the phone only while its volunteer still has money to give back
  const listed = houses.filter(
    (h) => h.status !== 'closed' || Number(money.get(h.id)?.outstanding ?? 0) > 0,
  );
  return Promise.all(
    [...new Set(listed.map((h) => h.projectId))].map(async (projectId) => {
      const [stages, source, issueTypes] = await Promise.all([
        stagesOf(prisma, projectId),
        projectPhotoSource(prisma, projectId, CONSTRUCTION_PHOTO),
        issues.typesOffered(projectId),
      ]);
      const keys = stages.map((s) => s.key);
      const workflow = listed.find((h) => h.projectId === projectId)!.project.workflowDefinition
        .key as (typeof STAGED_WORKFLOWS)[number];
      return {
        projectId,
        stagedWork: workflow,
        photoSource: source ?? 'camera_only',
        stages: stages.map((s) => ({ key: s.key, label: s.label })),
        issueTypes,
        houses: listed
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
            // a house waits for its people, a tube well for the advance that opens its work
            const needs = stagedWork(h.project.workflowDefinition.key)?.needs ?? [];
            const ready = needs.length
              ? needs.every((kind) => people.some((p) => p.targetId === h.id && p.kind === kind))
              : h.stage !== null;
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
                ready &&
                progress.current !== null,
              stuckIssueOpen: open.has(h.id),
              money: tubeWellMoney(money.get(h.id), resend.has(h.id)),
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
