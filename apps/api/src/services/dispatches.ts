import { uuidv7 } from '@css/shared';
import {
  type CourierAddress,
  courierAddressSchema,
  type DispatchCreate,
  PACKAGE_ITEM,
  type Receipt,
  receiptSchemaFor,
  transitLoss,
} from '@css/shared/distribution';
import { AT_WORK_STATUSES, projectStatusOf } from '@css/shared/projects';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Env } from '../config/env.js';
import type { Clock } from '../core/clock.js';
import { dhakaDate } from '../core/dhaka-day.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { IdempotencyService } from '../idempotency/idempotency.service.js';
import type { ProjectEvents } from '../notifications/project-events.js';
import type { ProjectVolunteersService } from './project-volunteers.js';
import type { ProjectViewer, ProjectsService } from './projects.js';

/** Newest first, by id (UUID v7 follows the time of creation and pages without gaps). */
const SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'desc' }]);

/** The component that sends packages to the volunteers of a distribution project. */
const DISPATCH_COMPONENT = 'dispatch_receive';

const DISPATCH = {
  id: true,
  projectId: true,
  volunteerId: true,
  quantity: true,
  dispatchedOn: true,
  courierAddress: true,
  note: true,
  createdAt: true,
  receivedQuantity: true,
  receivedOn: true,
  plannedOn: true,
  shortfallReason: true,
  receivedAt: true,
  volunteer: { select: { user: { select: { displayName: true } } } },
} satisfies Prisma.StockDispatchSelect;
type DispatchRow = Prisma.StockDispatchGetPayload<{ select: typeof DISPATCH }>;

const day = (d: Date) => d.toISOString().slice(0, 10);

/** One dispatch as the office and the volunteer read it, with its receipt once confirmed. */
function view(d: DispatchRow) {
  return {
    id: d.id,
    projectId: d.projectId,
    volunteerId: d.volunteerId,
    volunteerName: d.volunteer.user.displayName,
    quantity: d.quantity,
    dispatchedOn: day(d.dispatchedOn),
    courierAddress: courierAddressSchema.parse(d.courierAddress),
    note: d.note,
    recordedAt: d.createdAt.toISOString(),
    receipt:
      d.receivedAt && d.receivedOn && d.plannedOn && d.receivedQuantity !== null
        ? {
            receivedQuantity: d.receivedQuantity,
            receivedOn: day(d.receivedOn),
            plannedOn: day(d.plannedOn),
            shortfallReason: d.shortfallReason,
            receivedAt: d.receivedAt.toISOString(),
          }
        : null,
  };
}
export type DispatchView = ReturnType<typeof view>;

/** A volunteer's dispatches on a project, newest first. */
export async function dispatchesOf(
  db: Tx,
  projectId: string,
  volunteerId: string,
): Promise<DispatchView[]> {
  const rows = await db.stockDispatch.findMany({
    where: { projectId, volunteerId },
    orderBy: { id: 'desc' },
    select: DISPATCH,
  });
  return rows.map(view);
}

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Packages sent to the volunteers of a distribution project, and the volunteers' receipts. An RPM
 * or a Project Executive sends packages to a volunteer working on the project in the official's
 * own area, in as many rounds as needed, to the courier address on the volunteer's profile or one
 * typed for the dispatch. The volunteer confirms each dispatch once, with the number received and
 * the day the distribution is planned; a number lower than sent counts as lost in transit. Both
 * writes run once per Idempotency-Key.
 */
export class DispatchesService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly projects: ProjectsService,
    private readonly projectVolunteers: ProjectVolunteersService,
    private readonly idempotency: IdempotencyService,
    private readonly clock: Clock,
    private readonly events: ProjectEvents,
  ) {}

  private refuse(viewer: ProjectViewer): never {
    this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.denied', 403);
  }

  private async read(db: Tx, id: string): Promise<DispatchView> {
    return view(await db.stockDispatch.findUniqueOrThrow({ where: { id }, select: DISPATCH }));
  }

  /** A running project that sends packages: dispatches and receipts wait for both. */
  private async assertDispatching(db: Tx, project: { id: string; status: string }) {
    if (project.status !== 'active') throw new ApiError('workflow.guard.project_active', 409);
    const component = await db.projectComponent.findUnique({
      where: {
        projectId_componentKey: { projectId: project.id, componentKey: DISPATCH_COMPONENT },
      },
      select: { enabled: true },
    });
    if (!component?.enabled) throw new ApiError('stock.not_dispatching', 409);
  }

  // ---- the office

  async create(
    viewer: ProjectViewer,
    projectId: string,
    key: string | undefined,
    body: DispatchCreate,
  ): Promise<{ replay: boolean; dispatch: DispatchView }> {
    const actor = viewer.principal.userId;
    const outcome = await this.idempotency.runWithKey<{ id: string }>(
      key,
      { userId: actor, deviceSessionId: viewer.principal.sessionId },
      1,
      async (tx) => {
        // the project's row is locked, as the setup's save of the package list locks it, so the
        // first dispatch and a change of that list never cross
        const project = await this.projects.locked(tx, viewer, projectId);
        await this.assertDispatching(tx, project);
        const assignment = await tx.projectVolunteer.findFirst({
          // only a volunteer who accepted the project's rules reads and confirms a dispatch
          where: { ...WORKING_ASSIGNMENT, projectId, volunteerId: body.volunteerId },
          select: { id: true, volunteer: { select: { userId: true, courierAddress: true } } },
        });
        if (!assignment) throw new ApiError('volunteer.not_on_project', 422);
        // a blocklisted volunteer takes on no new work, packages included
        const blocked = await tx.blocklist.count({
          where: { subjectType: 'volunteer', subjectId: body.volunteerId, active: true },
        });
        if (blocked) throw new ApiError('workflow.guard.volunteer_not_blocked', 409);
        const reached = await tx.projectVolunteer.count({
          where: {
            AND: [
              { id: assignment.id },
              await this.projectVolunteers.reachable(tx, viewer, project),
            ],
          },
        });
        if (!reached) this.refuse(viewer);
        const courier = this.courierOf(body.courierAddress, assignment.volunteer.courierAddress);
        const id = uuidv7();
        await tx.stockDispatch.create({
          data: {
            id,
            projectId,
            volunteerId: body.volunteerId,
            quantity: body.quantity,
            dispatchedOn: asDate(body.dispatchedOn),
            courierAddress: courier,
            note: body.note ?? null,
            dispatchedBy: actor,
            createdBy: actor,
            updatedBy: actor,
          },
        });
        await tx.stockMovement.create({
          data: {
            id: uuidv7(),
            projectId,
            volunteerId: body.volunteerId,
            item: PACKAGE_ITEM,
            kind: 'sent',
            quantity: body.quantity,
            createdBy: actor,
          },
        });
        await this.audit.record(tx, {
          action: 'stock.dispatched',
          entityType: 'stock_dispatch',
          entityId: id,
          new: {
            projectId,
            volunteerId: body.volunteerId,
            quantity: body.quantity,
            dispatchedOn: body.dispatchedOn,
            courierTyped: body.courierAddress !== undefined,
          },
        });
        await this.events.packageSent(
          tx,
          id,
          projectId,
          assignment.volunteer.userId,
          body.quantity,
          actor,
        );
        return [{ id }];
      },
      { requestHash: JSON.stringify([projectId, body]) },
    );
    return {
      replay: outcome.replay,
      dispatch: await this.read(this.prisma, outcome.results[0]!.id),
    };
  }

  /** The typed address, else the one on the volunteer's profile; a dispatch always has one. */
  private courierOf(typed: CourierAddress | undefined, onProfile: unknown): CourierAddress {
    if (typed) return typed;
    const kept = courierAddressSchema.safeParse(onProfile);
    if (kept.success) return kept.data;
    throw new ApiError('validation.failed', 422, undefined, [
      { path: 'courierAddress', code: 'validation.required' },
    ]);
  }

  /**
   * The dispatches of a project to the volunteers in the caller's areas, newest first; to one
   * volunteer when one is named.
   */
  async list(
    viewer: ProjectViewer,
    projectId: string,
    query: PageQuery & { volunteerId?: string },
  ) {
    if (viewer.principal.kind === 'volunteer') this.refuse(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    if (!('programId' in project)) this.refuse(viewer);
    const binding = `projects.dispatches|${viewer.principal.userId}|${projectId}|${query.volunteerId ?? ''}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const where: Prisma.StockDispatchWhereInput = {
      projectId,
      ...(query.volunteerId ? { volunteerId: query.volunteerId } : {}),
      volunteer: {
        projectVolunteersVolunteer: {
          some: {
            AND: [
              { projectId },
              await this.projectVolunteers.reachable(this.prisma, viewer, project),
            ],
          },
        },
      },
    };
    const fetched = await this.prisma.stockDispatch.findMany({
      where: cursor ? { AND: [where, keysetWhere(SORT, cursor)] } : where,
      orderBy: orderBy(SORT, direction),
      take: query.limit + 1,
      select: DISPATCH,
    });
    const { rows, meta } = buildPage(fetched, {
      limit: query.limit,
      sort: SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
    return { rows: rows.map(view), meta };
  }

  // ---- the volunteer

  /** The caller's working assignment on the project, which the own dispatches wait for. */
  private async ownAssignment(db: Tx, principal: Principal, projectId: string) {
    const assignment = await db.projectVolunteer.findFirst({
      where: { ...WORKING_ASSIGNMENT, projectId, volunteer: { userId: principal.userId } },
      select: { volunteerId: true, regionLocationId: true },
    });
    if (!assignment) throw new ApiError('permission.not_found', 404);
    return assignment;
  }

  /** The caller's own dispatches on a project they work on, newest first. */
  async own(principal: Principal, projectId: string): Promise<DispatchView[]> {
    const { volunteerId } = await this.ownAssignment(this.prisma, principal, projectId);
    return dispatchesOf(this.prisma, projectId, volunteerId);
  }

  /**
   * The volunteer confirms one own dispatch, once: the packages received count as received, and
   * the gap to the number sent as damaged in transit, with the reason given.
   */
  async receive(
    principal: Principal,
    dispatchId: string,
    key: string | undefined,
    body: Receipt,
  ): Promise<{ replay: boolean; dispatch: DispatchView }> {
    const actor = principal.userId;
    const outcome = await this.idempotency.runWithKey<{ id: string }>(
      key,
      { userId: actor, deviceSessionId: principal.sessionId },
      1,
      async (tx) => {
        // only the caller's own dispatch is locked
        await tx.$queryRaw`SELECT d.id FROM stock_dispatches d JOIN volunteers v ON v.id = d.volunteer_id
          WHERE d.id = ${dispatchId}::uuid AND v.user_id = ${actor}::uuid FOR UPDATE OF d`;
        const dispatch = await tx.stockDispatch.findFirst({
          where: { id: dispatchId, volunteer: { userId: actor } },
          select: {
            projectId: true,
            volunteerId: true,
            quantity: true,
            dispatchedOn: true,
            dispatchedBy: true,
            receivedAt: true,
            project: { select: { status: true } },
          },
        });
        if (!dispatch) throw new ApiError('permission.not_found', 404);
        const assignment = await this.ownAssignment(tx, principal, dispatch.projectId);
        // packages already sent are confirmed until the project closes, even when the office
        // has stopped sending more
        if (!AT_WORK_STATUSES.includes(projectStatusOf(dispatch.project.status)))
          throw new ApiError('workflow.guard.project_active', 409);
        if (dispatch.receivedAt) throw new ApiError('stock.already_received', 409);
        const parsed = receiptSchemaFor(dispatch.quantity, {
          dispatchedOn: day(dispatch.dispatchedOn),
          today: dhakaDate(this.clock.now()),
        }).safeParse(body);
        if (!parsed.success)
          throw new ApiError(
            'validation.failed',
            422,
            undefined,
            parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.message })),
          );
        const receipt = parsed.data;
        const shortfall = transitLoss(dispatch.quantity, receipt.receivedQuantity);
        await tx.stockDispatch.update({
          where: { id: dispatchId },
          data: {
            receivedQuantity: receipt.receivedQuantity,
            receivedOn: asDate(receipt.receivedOn),
            plannedOn: asDate(receipt.plannedOn),
            shortfallReason: shortfall > 0 ? (receipt.shortfallReason ?? null) : null,
            receivedBy: actor,
            receivedAt: this.clock.now(),
            updatedBy: actor,
          },
        });
        const movement = (kind: 'received' | 'damaged', quantity: number, reason?: string) => ({
          id: uuidv7(),
          projectId: dispatch.projectId,
          volunteerId: dispatch.volunteerId,
          item: PACKAGE_ITEM,
          kind,
          quantity,
          reason: reason ?? null,
          createdBy: actor,
        });
        const movements = [];
        if (receipt.receivedQuantity > 0)
          movements.push(movement('received', receipt.receivedQuantity));
        // the packages that never arrived were lost on the way
        if (shortfall > 0) movements.push(movement('damaged', shortfall, receipt.shortfallReason));
        if (movements.length) await tx.stockMovement.createMany({ data: movements });
        await this.audit.record(tx, {
          action: 'stock.received',
          entityType: 'stock_dispatch',
          entityId: dispatchId,
          new: {
            projectId: dispatch.projectId,
            sent: dispatch.quantity,
            receivedQuantity: receipt.receivedQuantity,
            receivedOn: receipt.receivedOn,
            plannedOn: receipt.plannedOn,
          },
          reason: shortfall > 0 ? receipt.shortfallReason : undefined,
        });
        await this.events.packageReceived(
          tx,
          dispatchId,
          dispatch.projectId,
          assignment.regionLocationId,
          dispatch.dispatchedBy,
          receipt.receivedQuantity,
          actor,
        );
        return [{ id: dispatchId }];
      },
      { requestHash: JSON.stringify([dispatchId, body]) },
    );
    return {
      replay: outcome.replay,
      dispatch: await this.read(this.prisma, outcome.results[0]!.id),
    };
  }
}
