import { uuidv7 } from '@css/shared';
import {
  ISSUE_ACTIONS,
  ISSUE_ENTITY,
  ISSUE_LIMITS,
  ISSUE_LOG_COMPONENT,
  ISSUE_PHOTO,
  ISSUE_STATUSES,
  type IssueAssignBody,
  type IssueAssigneesQuery,
  type IssueCreateBody,
  type IssueReopenBody,
  type IssueResolveBody,
  type IssuesQuery,
  type IssueStatus,
  type IssueType,
  issueTypeOf,
  projectIssueTypes,
  reopenedStatus,
} from '@css/shared/issues';
import { AT_WORK_STATUSES } from '@css/shared/projects';
import { z } from 'zod';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import {
  applicationWhere,
  holdsPermission,
  issueWhere,
  projectWhere,
  type Scope,
} from '../access/scope.js';
import type { AccessService, RequestAccess } from '../access/service.js';
import { blockedAmong } from '../applications/work-assignments.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import { boundedRead } from '../core/bounded-read.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolation } from '../core/db-errors.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { literalContains } from '../core/search.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { IssueEvents } from '../notifications/issue-events.js';
import { HOLDING_STATES } from './budget-ledger.js';
import type { Replayable } from './uploads.js';

/** The permission that reads the issue log of a project. */
export const ISSUE_VIEW_PERMISSION = 'issue.view';
/** The permission that tells an issue of a project, and of a house inside its scope. */
export const ISSUE_RAISE_PERMISSION = 'issue.raise';
const RAISE = ISSUE_RAISE_PERMISSION;
const ASSIGN = 'issue.assign';
const RESOLVE = 'issue.resolve';
const TYPE_LIST = 'issue_type_default';

const person = z.object({ id: z.uuid(), name: z.string() });
const typeSchema = z.object({
  code: z.string(),
  label: z.object({ bn: z.string(), en: z.string() }),
});

/** An issue as its readers meet it (contract `Issue`). */
export const issueSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: typeSchema,
  description: z.string(),
  status: z.enum(ISSUE_STATUSES),
  raisedBy: person,
  assignedTo: person.nullable(),
  resolution: z
    .object({ text: z.string(), by: person, at: z.iso.datetime({ offset: true }) })
    .nullable(),
  /**
   * The house the issue is about. Its id and the beneficiary's name only for a reader whose
   * `application.view` reaches the application; anyone else learns the application number alone.
   */
  application: z
    .object({
      id: z.uuid().nullable(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
    })
    .nullable(),
  /** The photos of the raiser and of whoever resolved it, oldest first. */
  photos: z.array(
    z.object({ fileId: z.uuid(), by: person.nullable(), at: z.iso.datetime({ offset: true }) }),
  ),
  mayAssign: z.boolean(),
  mayResolve: z.boolean(),
  mayReopen: z.boolean(),
  /** The version a step carries back in `If-Match`. */
  version: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Issue = z.infer<typeof issueSchema>;

/** One issue with everything that happened to it, oldest first (contract `IssueDetail`). */
export const issueDetailSchema = issueSchema.extend({
  history: z.array(
    z.object({
      action: z.enum(ISSUE_ACTIONS),
      by: person.nullable(),
      at: z.iso.datetime({ offset: true }),
      /** The person the issue was given to. */
      assignee: person.nullable(),
      /** The solution of a resolved step, the reason of an issue opened again. */
      text: z.string().nullable(),
    }),
  ),
});
export type IssueDetail = z.infer<typeof issueDetailSchema>;

/** What the issue log of a project offers its reader (contract `IssueSummary`). */
export const issueSummarySchema = z.object({
  counts: z.object({
    new: z.number().int(),
    in_progress: z.number().int(),
    resolved: z.number().int(),
  }),
  /** The types a new issue may carry. */
  types: z.array(typeSchema),
  mayRaise: z.boolean(),
});
export type IssueSummary = z.infer<typeof issueSummarySchema>;

/** A person an issue may be given to, with their role on the project (contract `IssueAssignee`). */
export const issueAssigneeSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  role: z.string(),
});
export type IssueAssignee = z.infer<typeof issueAssigneeSchema>;

const PERSON = { select: { id: true, displayName: true } } as const;
const ISSUE = {
  id: true,
  projectId: true,
  applicationId: true,
  typeCode: true,
  description: true,
  status: true,
  raisedBy: true,
  resolution: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  raisedByRef: PERSON,
  assignedToRef: PERSON,
  resolvedByRef: PERSON,
  application: { select: { appNo: true } },
} as const satisfies Prisma.IssueSelect;
type IssueRow = Prisma.IssueGetPayload<{ select: typeof ISSUE }>;

/** The caller of a request with the access read for it. */
interface Viewer {
  principal: Principal;
  access: RequestAccess;
}

/** The log of one project: whether it takes work now, and the types it offers and knows. */
interface ProjectLog {
  open: boolean;
  enabled: boolean;
  settings: unknown;
  /** The admin's list, also the types taken out of use. */
  listed: (IssueType & { active: boolean })[];
}

/** What a step changes and tells, decided on the issue as it is inside the transaction. */
interface Step {
  action: 'assigned' | 'resolved' | 'reopened';
  from: readonly IssueStatus[];
  /** Whether the caller may take this step on the issue they read. */
  may: (tx: Tx, issue: StepIssue) => Promise<boolean>;
  change: (
    tx: Tx,
    issue: StepIssue,
  ) => Promise<{ data: Prisma.IssueUncheckedUpdateManyInput; status: IssueStatus }>;
  reason?: string;
  tell: (tx: Tx, issue: StepIssue) => Promise<void>;
}

const STEP_ISSUE = {
  id: true,
  projectId: true,
  applicationId: true,
  status: true,
  raisedBy: true,
  assignedTo: true,
  updatedAt: true,
  project: { select: { status: true } },
} as const satisfies Prisma.IssueSelect;
type StepIssue = Prisma.IssueGetPayload<{ select: typeof STEP_ISSUE }>;

const isOpen = (status: string) => (AT_WORK_STATUSES as readonly string[]).includes(status);
const named = (p: { id: string; displayName: string }) => ({ id: p.id, name: p.displayName });
const notFound = () => new ApiError('permission.not_found', 404);
const invalid = (path: string, code = 'validation.option_unknown') =>
  new ApiError('validation.failed', 422, undefined, [{ path, code }]);

/** The history entry a step leaves, and the action it stands for. */
const ENTRY = (action: string) => `${ISSUE_ENTITY}.${action}`;
const ACTION_OF = new Map(ISSUE_ACTIONS.map((action) => [ENTRY(action), action]));

/**
 * The issue log of a project (docs/BUSINESS_RULES.md, "House construction"): the people on the
 * site, the office and the Procurement Team raise an issue, with a house or without one; the
 * office gives it to a person working on the project; the office, or the Procurement Team for its
 * own part, writes the solution; its raiser or the office opens it again on the same record.
 * Everyone working on the project reads the log, an official of an area the issues of its houses
 * and those without one. Each step is audited, and the history a reader sees is a fixed reading
 * of those entries.
 */
export class IssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly events: IssueEvents,
    private readonly clock: Clock,
  ) {}

  /** The issues of a project inside the reader's reach, newest first. */
  async list(principal: Principal, scope: Scope, projectId: string, query: IssuesQuery) {
    await this.access.findProject(scope, projectId, { id: true });
    const viewer = { principal, access: await this.access.load(principal.userId) };
    const filter: Prisma.IssueWhereInput[] = [];
    if (query.status)
      filter.push({ status: query.status === 'open' ? { not: 'resolved' } : query.status });
    if (query.typeCode) filter.push({ typeCode: query.typeCode });
    if (query.applicationId) filter.push({ applicationId: query.applicationId });
    if (query.person === 'raised_by_me') filter.push({ raisedBy: principal.userId });
    if (query.person === 'assigned_to_me') filter.push({ assignedTo: principal.userId });
    const where = { AND: [{ projectId }, issueWhere(scope), ...filter] };
    return boundedRead(this.prisma, async (tx) => {
      const total = await tx.issue.count({ where });
      const rows = await tx.issue.findMany({
        where,
        select: ISSUE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
      return { rows: await this.views(tx, viewer, projectId, rows), total };
    });
  }

  /** How many issues stand in each state, the types offered and whether the reader may raise one. */
  async summary(principal: Principal, scope: Scope, projectId: string): Promise<IssueSummary> {
    await this.access.findProject(scope, projectId, { id: true });
    const viewer = { principal, access: await this.access.load(principal.userId) };
    const groups = await boundedRead(this.prisma, (tx) =>
      tx.issue.groupBy({
        by: ['status'],
        where: { AND: [{ projectId }, issueWhere(scope)] },
        _count: { _all: true },
      }),
    );
    const count = (status: IssueStatus) =>
      groups.find((g) => g.status === status)?._count._all ?? 0;
    const log = await this.log(this.prisma, projectId);
    return {
      counts: {
        new: count('new'),
        in_progress: count('in_progress'),
        resolved: count('resolved'),
      },
      types: offered(log),
      mayRaise: log.open && log.enabled && (await this.raisesOn(viewer, projectId)),
    };
  }

  /** The types a new issue of the project may carry; none while its log is off. */
  async typesOffered(projectId: string): Promise<IssueType[]> {
    const log = await this.log(this.prisma, projectId);
    return log.enabled ? offered(log) : [];
  }

  /** The types the person may raise an issue with on the project now; null when they may not. */
  async typesToRaise(principal: Principal, projectId: string): Promise<IssueType[] | null> {
    const viewer = { principal, access: await this.access.load(principal.userId) };
    const log = await this.log(this.prisma, projectId);
    return log.open && log.enabled && (await this.raisesOn(viewer, projectId))
      ? offered(log)
      : null;
  }

  /** One issue with its history. */
  async read(principal: Principal, scope: Scope, issueId: string): Promise<IssueDetail> {
    const row = await this.prisma.issue.findFirst({
      where: { AND: [{ id: issueId }, issueWhere(scope)] },
      select: ISSUE,
    });
    if (!row) throw this.hidden(principal);
    const viewer = { principal, access: await this.access.load(principal.userId) };
    return this.detail(this.prisma, viewer, row);
  }

  /**
   * A new issue. Whoever may raise one on the project raises one without a house; a house must
   * lie in the raiser's own reach and be approved. The same client id again answers the issue it
   * made.
   */
  async raise(
    principal: Principal,
    projectId: string,
    body: IssueCreateBody,
  ): Promise<Replayable<IssueDetail>> {
    const viewer = { principal, access: await this.access.load(principal.userId) };
    const view = await this.access.scopeFor(
      principal,
      viewer.access,
      ISSUE_VIEW_PERMISSION,
      'project',
    );
    await this.access.findProject(view, projectId, { id: true });
    if (!(await this.raisesOn(viewer, projectId))) throw this.refused(principal, RAISE);
    const earlier = await this.earlier(viewer, projectId, body.clientUuid);
    if (earlier) return { value: earlier, replay: true };
    await this.assertRaisable(this.prisma, viewer, projectId, body);
    try {
      const value = await this.prisma.$transaction(async (tx) =>
        this.detail(tx, viewer, await this.create(tx, principal, projectId, body)),
      );
      return { value, replay: false };
    } catch (error) {
      // the same issue sent twice at once: the second answers the first
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.earlier(viewer, projectId, body.clientUuid);
      if (!raced) throw error;
      return { value: raced, replay: true };
    }
  }

  /**
   * An issue raised as a step of another piece of work, such as a house that is stuck, inside its
   * transaction: the same right, checks, history entry and notices, so both exist or neither.
   */
  async raiseWith(
    tx: Tx,
    principal: Principal,
    projectId: string,
    body: IssueCreateBody,
  ): Promise<void> {
    const viewer = { principal, access: await this.access.load(principal.userId, tx) };
    if (!(await this.raisesOn(viewer, projectId, tx))) throw this.refused(principal, RAISE);
    await this.assertRaisable(tx, viewer, projectId, body);
    await this.create(tx, principal, projectId, body);
  }

  /** The house in the raiser's reach, the log open and on, and a type the project offers. */
  private async assertRaisable(
    db: Tx,
    viewer: Viewer,
    projectId: string,
    body: IssueCreateBody,
  ): Promise<void> {
    if (body.applicationId) await this.assertHouse(db, viewer, projectId, body.applicationId);
    const log = await this.log(db, projectId);
    if (!log.open) throw new ApiError('project.read_only', 409);
    if (!log.enabled) throw new ApiError('issue.log_off', 409);
    if (!offered(log).some((t) => t.code === body.typeCode)) throw invalid('typeCode');
  }

  private async create(
    tx: Tx,
    principal: Principal,
    projectId: string,
    body: IssueCreateBody,
  ): Promise<IssueRow> {
    const me = principal.userId;
    const now = this.clock.now();
    const id = uuidv7();
    const row = await tx.issue.create({
      select: ISSUE,
      data: {
        id,
        projectId,
        applicationId: body.applicationId ?? null,
        typeCode: body.typeCode,
        description: body.description,
        raisedBy: me,
        clientUuid: body.clientUuid,
        createdAt: now,
        createdBy: me,
        updatedAt: now,
        updatedBy: me,
      },
    });
    // the audit keeps that an issue was raised, never its text
    await this.audit.record(tx, {
      action: ENTRY('raised'),
      entityType: ISSUE_ENTITY,
      entityId: id,
      new: {
        status: 'new',
        projectId,
        applicationId: body.applicationId ?? null,
        typeCode: body.typeCode,
      },
      clientUuid: body.clientUuid,
    });
    await this.events.raised(tx, row, me);
    return row;
  }

  /** The people of the project an issue may be given to, by name, the officials first. */
  async assignees(
    principal: Principal,
    scope: Scope,
    issueId: string,
    query: IssueAssigneesQuery,
  ): Promise<IssueAssignee[]> {
    const issue = await this.prisma.issue.findFirst({
      where: { AND: [{ id: issueId }, issueWhere(scope)] },
      select: { id: true, projectId: true },
    });
    if (!issue) throw this.hidden(principal);
    const people = await this.membersOf(this.prisma, issue.projectId, {
      ...(query.q
        ? { displayName: { contains: literalContains(query.q), mode: 'insensitive' } }
        : {}),
    });
    const kept: IssueAssignee[] = [];
    for (const p of people)
      // a volunteer of the project reads every issue of it, an official those of their area
      if (p.kind === 'volunteer' || (await this.readsIssue(this.prisma, p.userId, issue.id)))
        kept.push({ userId: p.userId, name: p.name, role: p.role });
    return kept;
  }

  /** Gives an issue to a person who works on the project and may read it; it is then in progress. */
  async assign(
    principal: Principal,
    scope: Scope,
    issueId: string,
    ifMatch: string | undefined,
    body: IssueAssignBody,
  ): Promise<IssueDetail> {
    const to = body.assigneeUserId;
    return this.step(principal, issueId, ifMatch, {
      action: 'assigned',
      from: ['new', 'in_progress'],
      may: (tx, issue) => this.inReach(tx, scope, issue.id),
      change: async (tx, issue) => {
        const [member] = await this.membersOf(tx, issue.projectId, { id: to });
        if (!member || !(await this.readsIssue(tx, to, issue.id)))
          throw new ApiError('issue.assignee_not_on_project', 422);
        return { status: 'in_progress', data: { assignedTo: to } };
      },
      tell: (tx, issue) => this.events.assigned(tx, issue, to, principal.userId),
    });
  }

  /** The written solution of an issue, which everyone who reads the log sees. */
  async resolve(
    principal: Principal,
    scope: Scope,
    issueId: string,
    ifMatch: string | undefined,
    body: IssueResolveBody,
  ): Promise<IssueDetail> {
    return this.step(principal, issueId, ifMatch, {
      action: 'resolved',
      from: ['new', 'in_progress'],
      may: (tx, issue) => this.inReach(tx, scope, issue.id),
      change: async () => ({
        status: 'resolved',
        data: {
          resolution: body.resolution,
          resolvedBy: principal.userId,
          resolvedAt: this.clock.now(),
        },
      }),
      reason: body.resolution,
      tell: (tx, issue) => this.events.resolved(tx, issue, principal.userId),
    });
  }

  /**
   * Opens a resolved issue again, by its raiser or by the office. The person it was given to keeps
   * it; the solution leaves the record and stays in the history.
   */
  async reopen(
    principal: Principal,
    issueId: string,
    ifMatch: string | undefined,
    body: IssueReopenBody,
  ): Promise<IssueDetail> {
    return this.step(principal, issueId, ifMatch, {
      action: 'reopened',
      from: ['resolved'],
      may: async (tx, issue) => {
        if (issue.raisedBy === principal.userId) return true;
        const access = await this.access.load(principal.userId, tx);
        if (!holdsPermission(ASSIGN, access.grants)) return false;
        const office = await this.access.scopeFor(principal, access, ASSIGN, 'project', tx);
        return this.inReach(tx, office, issue.id);
      },
      change: async (_tx, issue) => ({
        status: reopenedStatus(issue.assignedTo !== null),
        data: { resolution: null, resolvedBy: null, resolvedAt: null },
      }),
      reason: body.reason,
      tell: (tx, issue) => this.events.reopened(tx, issue, principal.userId),
    });
  }

  /**
   * One step of an issue the caller reads: an issue out of their reach does not exist (404), a
   * step that is not theirs is refused (403), and so is one on a closed project or from another
   * state (409) and one from a version read before another step (412).
   */
  private async step(
    principal: Principal,
    issueId: string,
    ifMatch: string | undefined,
    step: Step,
  ): Promise<IssueDetail> {
    const me = principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const viewer = { principal, access: await this.access.load(me, tx) };
      const view = await this.access.scopeFor(
        principal,
        viewer.access,
        ISSUE_VIEW_PERMISSION,
        'project',
        tx,
      );
      const issue = await tx.issue.findFirst({
        where: { AND: [{ id: issueId }, issueWhere(view)] },
        select: STEP_ISSUE,
      });
      if (!issue) throw this.hidden(principal);
      if (!(await step.may(tx, issue))) throw this.refused(principal, ENTRY(step.action));
      if (!isOpen(issue.project.status)) throw new ApiError('project.read_only', 409);
      const from = issue.status as IssueStatus;
      if (!step.from.includes(from)) throw new ApiError('issue.step_refused', 409);
      assertIfMatch(ifMatch, issue.updatedAt);
      const { status, data } = await step.change(tx, issue);
      // the condition decides between two people who read the same version; the stored time is
      // finer than the one read, so the version is the millisecond it lies in
      const moved = await tx.issue.updateMany({
        where: {
          id: issueId,
          status: from,
          updatedAt: { gte: issue.updatedAt, lt: new Date(issue.updatedAt.getTime() + 1) },
        },
        data: { ...data, status, updatedBy: me },
      });
      if (!moved.count) throw new ApiError('conflict.stale_version', 412);
      await this.audit.record(tx, {
        action: ENTRY(step.action),
        entityType: ISSUE_ENTITY,
        entityId: issueId,
        old: { status: from, assignedTo: issue.assignedTo },
        new: { status, assignedTo: (data.assignedTo as string | undefined) ?? issue.assignedTo },
        reason: step.reason ?? null,
      });
      await step.tell(tx, issue);
      const row = await tx.issue.findUniqueOrThrow({ where: { id: issueId }, select: ISSUE });
      return this.detail(tx, viewer, row);
    });
  }

  private hidden(principal: Principal): ApiError {
    this.access.denied(principal.userId, ISSUE_VIEW_PERMISSION, ISSUE_ENTITY);
    return notFound();
  }

  private refused(principal: Principal, permission: string): ApiError {
    this.access.denied(principal.userId, permission, ISSUE_ENTITY);
    return new ApiError('permission.denied', 403);
  }

  private async inReach(db: Tx, scope: Scope, issueId: string): Promise<boolean> {
    return (await db.issue.count({ where: { AND: [{ id: issueId }, issueWhere(scope)] } })) > 0;
  }

  /** Whether the log of the project is the person's to read, this issue included. */
  private async readsIssue(db: Tx, userId: string, issueId: string): Promise<boolean> {
    const scope = await this.access.scopeOfUser(userId, ISSUE_VIEW_PERMISSION, 'project', db);
    return this.inReach(db, scope, issueId);
  }

  /**
   * Whether the person may raise an issue on the project: an official through their reach of it,
   * a volunteer through a grant their work on the project gives.
   */
  private async raisesOn(
    { principal, access }: Viewer,
    projectId: string,
    db: Tx = this.prisma,
  ): Promise<boolean> {
    if (
      access.grants.some(
        (g) =>
          g.permission === RAISE &&
          g.projectId === projectId &&
          (g.scopeType === 'SELF' || g.scopeType === 'ASSIGNED'),
      )
    )
      return true;
    const scope = await this.access.scopeFor(principal, access, RAISE, 'project', db);
    return (
      (await db.project.count({
        where: { AND: [{ id: projectId }, projectWhere(scope)] },
      })) > 0
    );
  }

  /** A house in the raiser's own reach (404), approved or at a later step (409). */
  private async assertHouse(
    db: Tx,
    { principal, access }: Viewer,
    projectId: string,
    id: string,
  ): Promise<void> {
    const scope = await this.access.scopeFor(principal, access, RAISE, 'application', db);
    const found = await db.application.findFirst({
      where: { AND: [{ id, projectId, deletedAt: null }, applicationWhere(scope)] },
      select: { status: true },
    });
    if (!found) {
      this.access.denied(principal.userId, RAISE, 'application');
      throw notFound();
    }
    if (!HOLDING_STATES.includes(found.status))
      throw new ApiError('issue.application_not_approved', 409);
  }

  /** The issue an earlier request with this client id raised; used for anything else it is refused. */
  private async earlier(
    viewer: Viewer,
    projectId: string,
    clientUuid: string,
  ): Promise<IssueDetail | null> {
    const row = await this.prisma.issue.findUnique({ where: { clientUuid }, select: ISSUE });
    if (!row) return null;
    if (row.projectId !== projectId || row.raisedBy !== viewer.principal.userId)
      throw invalid('clientUuid', 'validation.failed');
    return this.detail(this.prisma, viewer, row);
  }

  private async log(db: Tx, projectId: string): Promise<ProjectLog> {
    const project = await db.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        status: true,
        projectComponentsProject: {
          where: { componentKey: ISSUE_LOG_COMPONENT },
          select: { enabled: true, settings: true },
        },
      },
    });
    const rows = await db.referenceList.findMany({
      where: { listKey: TYPE_LIST },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      select: { code: true, labelBn: true, labelEn: true, active: true },
    });
    const component = project.projectComponentsProject[0];
    return {
      open: isOpen(project.status),
      enabled: component?.enabled ?? false,
      settings: component?.settings,
      listed: rows.map((r) => ({
        code: r.code,
        label: { bn: r.labelBn, en: r.labelEn },
        active: r.active,
      })),
    };
  }

  /**
   * The people who work on a project and may be given its work: its PM, the RPMs of its areas, its
   * staff, and its volunteers with the rules accepted who are not on the blocklist; the first
   * ones by name, the officials before the volunteers.
   */
  private async membersOf(db: Tx, projectId: string, filter: Prisma.UserWhereInput) {
    const rows = await db.user.findMany({
      where: {
        AND: [
          { kind: { in: ['staff', 'volunteer'] }, state: 'active' },
          filter,
          {
            OR: [
              { programsPmUser: { some: { projectsProgram: { some: { id: projectId } } } } },
              { projectAreasRpmUser: { some: { projectId } } },
              { projectStaffUser: { some: { projectId, endedAt: null } } },
              {
                volunteersUser: {
                  is: {
                    projectVolunteersVolunteer: { some: { ...WORKING_ASSIGNMENT, projectId } },
                  },
                },
              },
            ],
          },
        ],
      },
      orderBy: [{ kind: 'asc' }, { displayName: 'asc' }, { id: 'asc' }],
      take: ISSUE_LIMITS.assignees,
      select: {
        id: true,
        kind: true,
        displayName: true,
        projectStaffUser: { where: { projectId, endedAt: null }, select: { roleKey: true } },
        projectAreasRpmUser: { where: { projectId }, take: 1, select: { id: true } },
        volunteersUser: {
          select: {
            id: true,
            type: true,
            projectVolunteersVolunteer: {
              where: { projectId, endedAt: null },
              select: { isPaid: true },
            },
          },
        },
      },
    });
    const blocked = await blockedAmong(
      db,
      rows.flatMap((r) => (r.volunteersUser ? [r.volunteersUser.id] : [])),
    );
    return rows
      .filter((r) => !r.volunteersUser || !blocked.has(r.volunteersUser.id))
      .map((r) => ({
        userId: r.id,
        name: r.displayName,
        kind: r.kind,
        role: r.volunteersUser
          ? `volunteer_${
              r.volunteersUser.projectVolunteersVolunteer.some((v) => v.isPaid)
                ? 'paid'
                : r.volunteersUser.type
            }`
          : (r.projectStaffUser[0]?.roleKey ??
            (r.projectAreasRpmUser.length ? 'regional_program_manager' : 'program_manager')),
      }));
  }

  private async detail(db: Tx, viewer: Viewer, row: IssueRow): Promise<IssueDetail> {
    const [view] = await this.views(db, viewer, row.projectId, [row]);
    return { ...view!, history: await this.history(db, row.id) };
  }

  /**
   * What happened to an issue, read from its audit entries as a fixed projection: who, what, when,
   * the person it was given to, and the solution or the reason. Never the entry itself.
   */
  private async history(db: Tx, issueId: string): Promise<IssueDetail['history']> {
    const entries = await db.auditLog.findMany({
      where: {
        entityType: ISSUE_ENTITY,
        entityId: issueId,
        action: { in: [...ACTION_OF.keys()] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { action: true, createdAt: true, reason: true, new: true, actorUser: PERSON },
    });
    const givenTo = (value: unknown): string | null => {
      const parsed = z.object({ assignedTo: z.uuid() }).safeParse(value);
      return parsed.success ? parsed.data.assignedTo : null;
    };
    const steps = entries.map((e) => ({
      action: ACTION_OF.get(e.action)!,
      by: e.actorUser ? named(e.actorUser) : null,
      at: e.createdAt.toISOString(),
      assigneeId: e.action === ENTRY('assigned') ? givenTo(e.new) : null,
      text: e.reason,
    }));
    const people = await db.user.findMany({
      where: { id: { in: steps.flatMap((s) => (s.assigneeId ? [s.assigneeId] : [])) } },
      ...PERSON,
    });
    const names = new Map(people.map((p) => [p.id, named(p)]));
    return steps.map(({ assigneeId, ...s }) => ({
      ...s,
      assignee: assigneeId ? (names.get(assigneeId) ?? null) : null,
    }));
  }

  /** The issues of one project as the caller meets them, with what they may do to each. */
  private async views(
    db: Tx,
    { principal, access }: Viewer,
    projectId: string,
    rows: IssueRow[],
  ): Promise<Issue[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const reached = async (permission: string) => {
      if (!holdsPermission(permission, access.grants)) return new Set<string>();
      const scope = await this.access.scopeFor(principal, access, permission, 'project', db);
      const found = await db.issue.findMany({
        where: { AND: [{ id: { in: ids } }, issueWhere(scope)] },
        select: { id: true },
      });
      return new Set(found.map((f) => f.id));
    };
    const log = await this.log(db, projectId);
    const assigns = await reached(ASSIGN);
    const resolves = await reached(RESOLVE);
    const houses = await this.housesOf(db, { principal, access }, rows);
    const links = await db.fileLink.findMany({
      where: {
        entityType: ISSUE_ENTITY,
        entityId: { in: ids },
        slot: ISSUE_PHOTO,
        file: { deletedAt: null },
      },
      orderBy: { id: 'asc' },
      select: {
        entityId: true,
        file: { select: { id: true, uploadedAt: true, uploadedByRef: PERSON } },
      },
    });
    return rows.map((r) => {
      const status = r.status as IssueStatus;
      const pending = log.open && status !== 'resolved';
      return {
        id: r.id,
        projectId: r.projectId,
        type: issueTypeOf(r.typeCode, log.settings, log.listed),
        description: r.description,
        status,
        raisedBy: named(r.raisedByRef),
        assignedTo: r.assignedToRef ? named(r.assignedToRef) : null,
        resolution:
          r.resolution !== null && r.resolvedByRef && r.resolvedAt
            ? {
                text: r.resolution,
                by: named(r.resolvedByRef),
                at: r.resolvedAt.toISOString(),
              }
            : null,
        application: r.applicationId
          ? (houses.get(r.applicationId) ?? {
              id: null,
              appNo: r.application?.appNo ?? null,
              beneficiaryName: null,
            })
          : null,
        photos: links
          .filter((l) => l.entityId === r.id)
          .map(({ file }) => ({
            fileId: file.id,
            by: file.uploadedByRef ? named(file.uploadedByRef) : null,
            at: file.uploadedAt.toISOString(),
          })),
        mayAssign: pending && assigns.has(r.id),
        mayResolve: pending && resolves.has(r.id),
        mayReopen:
          log.open &&
          status === 'resolved' &&
          (r.raisedBy === principal.userId || assigns.has(r.id)),
        version: etagOf(r.updatedAt),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  /** The applications behind the issues the caller may open, with the beneficiary's name. */
  private async housesOf(db: Tx, { principal, access }: Viewer, rows: IssueRow[]) {
    const ids = [...new Set(rows.flatMap((r) => (r.applicationId ? [r.applicationId] : [])))];
    const permission = 'application.view';
    if (!ids.length || !holdsPermission(permission, access.grants))
      return new Map<string, NonNullable<Issue['application']>>();
    const scope = await this.access.scopeFor(principal, access, permission, 'application', db);
    const found = await db.application.findMany({
      where: { AND: [{ id: { in: ids }, deletedAt: null }, applicationWhere(scope)] },
      select: { id: true, appNo: true, beneficiary: { select: { name: true } } },
    });
    return new Map(
      found.map((a) => [
        a.id,
        { id: a.id, appNo: a.appNo, beneficiaryName: a.beneficiary?.name ?? null },
      ]),
    );
  }
}

/** The types a new issue may carry. */
const offered = (log: ProjectLog): IssueType[] =>
  projectIssueTypes(
    log.settings,
    log.listed.filter((t) => t.active).map(({ code, label }) => ({ code, label })),
  );
