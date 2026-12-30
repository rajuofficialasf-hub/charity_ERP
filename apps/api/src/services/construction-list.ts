import {
  endedUndone,
  HOUSE_WORKER_KINDS,
  type HouseFilter,
  NOT_STARTED,
  STAGED_WORKFLOWS,
  type StagedWork,
  stagedWork,
  stagesHeldAt,
} from '@css/shared/construction';
import { projectStages, STAGES_COMPONENT } from '@css/shared/projects';
import { z } from 'zod';
import { applicationWhere, holdsPermission, projectWhere, type Scope } from '../access/scope.js';
import type { EffectiveAccess } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import { WORKERS_GIVEN_WHILE } from '../applications/daee.js';
import { latestUpdates } from '../applications/construction-state.js';
import { HOUSE_WHERE } from '../applications/house-workers.js';
import { officeKeyset, officeOrderBy, officeSort } from '../applications/list-order.js';
import type { Principal } from '../auth/principal.js';
import type { Env } from '../config/env.js';
import { boundedRead } from '../core/bounded-read.js';
import { etagOf } from '../core/etag.js';
import {
  buildPage,
  decodeCursor,
  type PageNumberQuery,
  type PageQuery,
  pageOffset,
} from '../core/pagination.js';
import type { PrismaService } from '../core/prisma.service.js';
import { literalContains } from '../core/search.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { paidAheadOf } from './project-account.js';

const READ = 'application.view';
const ASSIGN = 'volunteer.assign_project';

const label = z.object({ bn: z.string(), en: z.string() });
const person = z.object({ userId: z.uuid(), name: z.string() });

/** A house, or a tube well, as the construction tab lists it (contract `House`). */
export const houseSchema = z.object({
  id: z.uuid(),
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  districtName: label,
  unionName: label,
  status: z.string(),
  /** How the house ended: built, or not built; null while it is at work. */
  outcome: z.string().nullable(),
  /** The stage the work stands at; null until a house has both its people, a tube well its first advance. */
  stage: z.string().nullable(),
  paidVolunteer: person.nullable(),
  daee: person.nullable(),
  /** Whether the latest update says the work of the current stage is stuck. */
  stuck: z.boolean(),
  /** The latest day an update was written for; null before the first. */
  updatedOn: z.iso.date().nullable(),
  /** Whether the reader may give the house its people now. */
  mayAssignWorkers: z.boolean(),
  /** The version the house is given its people under. */
  etag: z.string(),
  /**
   * A tube well's money paid ahead, for a reader of the project's ledger: the advances, the
   * vouchers verified and what is still to come back. Null for a house and for any other reader.
   */
  money: z
    .object({ advances: z.string(), vouchersVerified: z.string(), outstanding: z.string() })
    .nullable(),
});
export type House = z.infer<typeof houseSchema>;

/** How many houses stand at each stage in the reader's reach (contract `HouseSummary`). */
export const houseSummarySchema = z.object({
  total: z.number().int(),
  /** The houses still without a paid volunteer or a Local দায়ী; the tube wells without an advance. */
  notStarted: z.number().int(),
  /** The houses with both people, the tube wells with an advance, and no stage yet. */
  ready: z.number().int(),
  completed: z.number().int(),
  /** The houses closed without being built, the tube wells closed without being installed. */
  notBuilt: z.number().int(),
  /** The project's stages in their order. */
  stages: z.array(z.object({ key: z.string(), label, count: z.number().int() })),
  /** The paid volunteers who hold a house, for the filter. */
  paidVolunteers: z.array(person),
});
export type HouseSummary = z.infer<typeof houseSummarySchema>;

/** The states of a house nobody works on any more. */
const ENDED = ['completed', 'closed'];

interface HouseViewer {
  principal: Principal;
  scope: Scope;
}

const heldWork = (where: Prisma.WorkAssignmentWhereInput): Prisma.WorkAssignmentWhereInput => ({
  ...where,
  targetType: 'application',
  activeTo: null,
});

/**
 * The approved houses of a construction project, or the approved tube wells of a safe water
 * project, for the office: the list with each one's people and its stage, and how many stand at
 * each stage, both inside the reader's reach. A project of another kind has neither and answers
 * 404.
 */
export class ConstructionListService {
  constructor(
    private readonly env: Pick<Env, 'CURSOR_SECRET'>,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async list(
    viewer: HouseViewer,
    projectId: string,
    query: HouseFilter & PageQuery & PageNumberQuery,
  ) {
    const { access, work, workflowKey } = await this.houseProject(viewer, projectId);
    const binding = `construction.houses|${viewer.principal.userId}|${projectId}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const offset = pageOffset(query);
    const filter: Prisma.ApplicationWhereInput = {
      AND: [this.base(viewer, projectId), await this.filterOf(projectId, query, work)],
    };
    const { fetched, total } = await boundedRead(this.prisma, async (tx) => ({
      fetched: await tx.application.findMany({
        where: cursor ? { AND: [filter, officeKeyset(false, cursor.v, cursor.d)] } : filter,
        orderBy: officeOrderBy(false, direction),
        skip: offset,
        take: query.limit + 1,
        select: {
          id: true,
          appNo: true,
          status: true,
          outcome: true,
          stage: true,
          submittedAt: true,
          updatedAt: true,
          beneficiary: { select: { name: true } },
          district: { select: { nameBn: true, nameEn: true } },
          union: { select: { nameBn: true, nameEn: true } },
        },
      }),
      total: query.include === 'total' ? await tx.application.count({ where: filter }) : undefined,
    }));
    const { rows, meta } = buildPage(fetched, {
      limit: query.limit,
      sort: officeSort(false),
      direction,
      hadCursor: Boolean(cursor) || Boolean(offset),
      secret: this.env.CURSOR_SECRET,
      binding,
      total,
    });
    const ids = rows.map((r) => r.id);
    const [updates, people, assignable, money] = await Promise.all([
      latestUpdates(this.prisma, ids),
      this.prisma.workAssignment.findMany({
        where: heldWork({ targetId: { in: ids }, kind: { in: [...HOUSE_WORKER_KINDS] } }),
        select: {
          targetId: true,
          kind: true,
          assigneeUser: { select: { id: true, displayName: true } },
        },
      }),
      this.assignable(viewer.principal, access, ids),
      this.paidAhead(viewer.principal, workflowKey, projectId, ids),
    ]);
    const held = new Map(
      people.map((p) => [
        `${p.targetId}|${p.kind}`,
        { userId: p.assigneeUser.id, name: p.assigneeUser.displayName },
      ]),
    );
    return {
      rows: rows.map((r): House => ({
        id: r.id,
        appNo: r.appNo,
        beneficiaryName: r.beneficiary?.name ?? null,
        districtName: { bn: r.district.nameBn, en: r.district.nameEn },
        unionName: { bn: r.union.nameBn, en: r.union.nameEn },
        status: r.status,
        outcome: r.outcome,
        stage: r.stage,
        paidVolunteer: held.get(`${r.id}|paid_volunteer`) ?? null,
        daee: held.get(`${r.id}|local_daee`) ?? null,
        stuck: r.status === 'implementation' && updates.get(r.id)?.blockedAt === r.stage,
        updatedOn: updates.get(r.id)?.on ?? null,
        mayAssignWorkers: WORKERS_GIVEN_WHILE.includes(r.status) && assignable.has(r.id),
        etag: etagOf(r.updatedAt),
        money: money?.get(r.id) ?? null,
      })),
      meta,
    };
  }

  async summary(viewer: HouseViewer, projectId: string): Promise<HouseSummary> {
    const { work } = await this.houseProject(viewer, projectId);
    const base = this.base(viewer, projectId);
    const [groups, component, holders] = await Promise.all([
      boundedRead(this.prisma, (tx) =>
        tx.application.groupBy({
          by: ['status', 'stage', 'outcome'],
          where: base,
          _count: { _all: true },
        }),
      ),
      this.prisma.projectComponent.findUnique({
        where: { projectId_componentKey: { projectId, componentKey: STAGES_COMPONENT } },
        select: { settings: true },
      }),
      this.prisma.workAssignment.findMany({
        where: heldWork({ projectId, kind: 'paid_volunteer' }),
        select: { targetId: true, assigneeUser: { select: { id: true, displayName: true } } },
      }),
    ]);
    const count = (match: (g: (typeof groups)[number]) => boolean) =>
      groups.filter(match).reduce((sum, g) => sum + g._count._all, 0);
    const working = (stage: string | null) =>
      count((g) => !ENDED.includes(g.status) && g.stage === stage);
    const closedUnbuilt = (g: (typeof groups)[number]) => endedUndone(work, g);
    // a paid volunteer is named only for a house the reader reaches
    const reached = holders.length
      ? new Set(
          (
            await this.prisma.application.findMany({
              where: { AND: [base, { id: { in: holders.map((h) => h.targetId) } }] },
              select: { id: true },
            })
          ).map((a) => a.id),
        )
      : new Set<string>();
    const named = new Map(
      holders
        .filter((h) => reached.has(h.targetId))
        .map((h) => [h.assigneeUser.id, h.assigneeUser.displayName]),
    );
    return {
      total: count(() => true),
      notStarted: working(null),
      ready: working(work.entryStage),
      completed: count((g) => ENDED.includes(g.status) && !closedUnbuilt(g)),
      notBuilt: count(closedUnbuilt),
      stages: projectStages(component?.settings).map((s) => ({
        key: s.key,
        label: s.label,
        count: stagesHeldAt(work, s.key).reduce((sum, stage) => sum + working(stage), 0),
      })),
      paidVolunteers: [...named]
        .map(([userId, name]) => ({ userId, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'bn') || a.userId.localeCompare(b.userId)),
    };
  }

  private base(viewer: HouseViewer, projectId: string): Prisma.ApplicationWhereInput {
    return {
      AND: [{ projectId, deletedAt: null, ...HOUSE_WHERE }, applicationWhere(viewer.scope)],
    };
  }

  /**
   * The money paid ahead of these tube wells, read only on work paid ahead and for a holder of the
   * ledger on this project; null otherwise. The ids are the page the reader already reached.
   */
  private async paidAhead(
    principal: Principal,
    workflowKey: string,
    projectId: string,
    ids: string[],
  ): Promise<Map<string, NonNullable<House['money']>> | null> {
    if (workflowKey !== 'advance_voucher' || !ids.length) return null;
    if (!(await this.access.holdsOnProject(principal.userId, 'ledger.view', projectId)))
      return null;
    const paid = await paidAheadOf(this.prisma, ids);
    return new Map(
      [...paid].map(([id, m]) => [
        id,
        { advances: m.advances, vouchersVerified: m.vouchersVerified, outstanding: m.outstanding },
      ]),
    );
  }

  /**
   * 404 for a volunteer, for a project out of reach and for one whose applications are not worked
   * stage by stage.
   */
  private async houseProject(
    { principal }: HouseViewer,
    projectId: string,
  ): Promise<{ access: EffectiveAccess; work: StagedWork; workflowKey: string }> {
    if (principal.kind !== 'staff') {
      this.access.denied(principal.userId, READ, 'application');
      throw new ApiError('permission.not_found', 404);
    }
    const access = await this.access.load(principal.userId);
    const scope = await this.access.scopeFor(principal, access, READ, 'project');
    const reached = await this.prisma.project.findFirst({
      where: {
        AND: [
          { id: projectId, workflowDefinition: { key: { in: [...STAGED_WORKFLOWS] } } },
          projectWhere(scope),
        ],
      },
      select: { workflowDefinition: { select: { key: true } } },
    });
    const work = stagedWork(reached?.workflowDefinition.key);
    if (!work || !reached) throw new ApiError('permission.not_found', 404);
    return { access, work, workflowKey: reached.workflowDefinition.key };
  }

  private async filterOf(
    projectId: string,
    query: HouseFilter,
    work: StagedWork,
  ): Promise<Prisma.ApplicationWhereInput> {
    const and: Prisma.ApplicationWhereInput[] = [];
    if (query.stage)
      and.push({
        stage: query.stage === NOT_STARTED ? null : { in: stagesHeldAt(work, query.stage) },
        status: { notIn: ENDED },
      });
    if (query.districtId) and.push({ districtId: query.districtId });
    if (query.unionId) and.push({ unionId: query.unionId });
    const given = (where: Prisma.WorkAssignmentWhereInput) =>
      this.prisma.workAssignment
        .findMany({ where: heldWork({ projectId, ...where }), select: { targetId: true } })
        .then((rows) => rows.map((r) => r.targetId));
    if (query.missing)
      and.push({
        // work that takes no such person lacks none
        id: work.gives.includes(query.missing)
          ? { notIn: await given({ kind: query.missing }) }
          : { in: [] },
        status: { notIn: ENDED },
      });
    if (query.paidVolunteerUserId)
      and.push({
        id: {
          in: await given({ kind: 'paid_volunteer', assigneeUserId: query.paidVolunteerUserId }),
        },
      });
    const term = query.q?.trim();
    if (term)
      and.push({
        OR: [
          { appNo: term.toUpperCase() },
          { beneficiary: { name: { contains: literalContains(term), mode: 'insensitive' } } },
        ],
      });
    return { AND: and };
  }

  /** Those of the houses the reader may give people to. */
  private async assignable(
    principal: Principal,
    access: EffectiveAccess,
    ids: string[],
  ): Promise<Set<string>> {
    if (!ids.length || !holdsPermission(ASSIGN, access.grants)) return new Set();
    const scope = await this.access.scopeFor(principal, access, ASSIGN, 'application');
    const rows = await this.prisma.application.findMany({
      where: { AND: [{ id: { in: ids } }, applicationWhere(scope)] },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }
}
