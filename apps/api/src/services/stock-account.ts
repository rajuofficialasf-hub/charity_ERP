import { uuidv7 } from '@css/shared';
import {
  HANDOVER_OUTCOMES,
  PACKAGE_ITEM,
  type Remainder,
  type StockAccount,
  stockBalance,
  sumStockAccounts,
} from '@css/shared/distribution';
import { AT_WORK_STATUSES, projectStatusOf } from '@css/shared/projects';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import { boundedRead } from '../core/bounded-read.js';
import type { Clock } from '../core/clock.js';
import { etagOf } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { AlertsService } from './alerts.js';
import { postDistributionCost } from './distribution-ledger.js';
import { photosRequiredPresent } from './distribution-photos.js';
import type { ProjectVolunteersService } from './project-volunteers.js';
import type { ProjectViewer, ProjectsService } from './projects.js';

/** The volunteer's remaining figure, as the account shows it beside the cells. */
export interface RemainderView {
  quantity: number;
  note: string | null;
  reportedAt: string;
  verifiedAt: string | null;
  verifiedByName: string | null;
  /**
   * The version of the figure read against the account beside it, for the If-Match of its
   * change or verification.
   */
  version: string;
}

/** One volunteer's account on a project, balanced or not, with the remaining figure given. */
export interface VolunteerStock extends StockAccount {
  volunteerId: string;
  volunteerName: string;
  difference: number;
  balanced: boolean;
  remainder: RemainderView | null;
}

interface AccountRow {
  volunteer_id: string;
  volunteer_name: string;
  sent: number;
  received: number;
  distributed: number;
  remaining: number;
  damaged: number;
  shortage: number;
  quantity: number | null;
  note: string | null;
  reported_at: Date | null;
  verified_at: Date | null;
  verified_by_name: string | null;
  updated_at: Date | null;
  movements: string | null;
}

/**
 * The version of a remaining figure together with the account beside it: the figure's own change
 * and the number of the volunteer's stock movements, which only grow. A row written after the
 * office read the account changes it, so a verification never settles a figure against an account it did not see.
 */
export function remainderVersion(updatedAt: Date, movements: string | null): string {
  return etagOf(updatedAt).replace(/"$/, `.${movements ?? '0'}"`);
}

/** 412 conflict.stale_version unless If-Match names the version read (a weak tag allowed). */
function assertVersion(header: string | undefined, version: string): void {
  const given = header?.trim().replace(/^W\//, '');
  if (!given || given !== version) throw new ApiError('conflict.stale_version', 412);
}

/**
 * Takes the stock of one volunteer on one project for the rest of the transaction: every writer
 * that takes packages out of the volunteer's hands or settles them waits here, so two of them
 * never read the same packages as still in hand.
 */
export async function lockStock(tx: Tx, projectId: string, volunteerId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stock:${projectId}:${volunteerId}`}))`;
}

/**
 * The packages still in a volunteer's hands on a project, as an SQL expression over the project
 * and the volunteer a query names: received, less those given out, less those damaged on a
 * distribution day, less a remaining figure the office has verified, which settles those packages
 * (returned to the office, for example).
 */
export function inHandSql(projectId: Prisma.Sql, volunteerId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(COALESCE((
      SELECT SUM(CASE
               WHEN kind = 'received' THEN quantity
               WHEN kind = 'distributed' THEN -quantity
               WHEN kind = 'damaged' AND activity_id IS NOT NULL THEN -quantity
               ELSE 0 END)
        FROM stock_movements
       WHERE project_id = ${projectId} AND volunteer_id = ${volunteerId}
         AND item = ${PACKAGE_ITEM}), 0)
      - COALESCE((
      SELECT quantity FROM stock_remainders
       WHERE project_id = ${projectId} AND volunteer_id = ${volunteerId}
         AND verified_at IS NOT NULL), 0))::int`;
}

/** The packages still in the volunteer's hands (`inHandSql`). The caller holds `lockStock`. */
export async function packagesInHand(
  tx: Tx,
  projectId: string,
  volunteerId: string,
): Promise<number> {
  const [held] = await tx.$queryRaw<{ in_hand: number }[]>`
    SELECT ${inHandSql(Prisma.sql`${projectId}::uuid`, Prisma.sql`${volunteerId}::uuid`)} AS in_hand`;
  return held?.in_hand ?? 0;
}

/** The accounts of these volunteers on the project, by name. */
async function accountsOf(
  db: Tx,
  projectId: string,
  volunteerIds: readonly string[],
): Promise<VolunteerStock[]> {
  if (!volunteerIds.length) return [];
  const rows = await db.$queryRaw<AccountRow[]>`
    SELECT v.id AS volunteer_id, u.display_name AS volunteer_name,
           b.sent::int AS sent, b.received::int AS received, b.distributed::int AS distributed,
           coalesce(r.quantity, 0)::int AS remaining, b.damaged::int AS damaged,
           (SELECT count(DISTINCT t.application_id)::int
              FROM activities t JOIN applications a ON a.id = t.application_id
             WHERE t.project_id = ${projectId}::uuid AND t.type = 'distribution'
               AND t.outcome = 'shortage' AND a.owner_volunteer_id = v.id) AS shortage,
           r.quantity, r.note, r.reported_at, r.verified_at, r.updated_at,
           (SELECT count(*)::text FROM stock_movements m
             WHERE m.project_id = ${projectId}::uuid AND m.volunteer_id = v.id) AS movements,
           vu.display_name AS verified_by_name
      FROM volunteers v
      JOIN users u ON u.id = v.user_id
      -- the figures of stock_balances, summed from this volunteer's own movements: the view sums
      -- every project's before it can be narrowed to one
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'sent'), 0) AS sent,
               coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'received'), 0) AS received,
               coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'distributed'), 0) AS distributed,
               coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'damaged'), 0) AS damaged
          FROM stock_movements m
         WHERE m.project_id = ${projectId}::uuid AND m.volunteer_id = v.id
           AND m.item = ${PACKAGE_ITEM}
      ) b
      LEFT JOIN stock_remainders r ON r.project_id = ${projectId}::uuid AND r.volunteer_id = v.id
      LEFT JOIN users vu ON vu.id = r.verified_by
     WHERE v.id = ANY(${volunteerIds}::uuid[])
     ORDER BY u.display_name, v.id`;
  return rows.map((r) => {
    const cells: StockAccount = {
      sent: r.sent,
      received: r.received,
      distributed: r.distributed,
      remaining: r.remaining,
      damaged: r.damaged,
      shortage: r.shortage,
    };
    return {
      volunteerId: r.volunteer_id,
      volunteerName: r.volunteer_name,
      ...cells,
      ...stockBalance(cells),
      remainder:
        r.quantity !== null && r.reported_at && r.updated_at
          ? {
              quantity: r.quantity,
              note: r.note,
              reportedAt: r.reported_at.toISOString(),
              verifiedAt: r.verified_at?.toISOString() ?? null,
              verifiedByName: r.verified_by_name,
              version: remainderVersion(r.updated_at, r.movements),
            }
          : null,
    };
  });
}

/**
 * The whole project's account as the close reads it: the movements of every volunteer, and only
 * the remaining figures the office verified, since a figure the volunteer alone wrote proves
 * nothing yet. Answers the figures written but not verified apart.
 */
export async function projectAccountAtClose(
  tx: Tx,
  projectId: string,
): Promise<StockAccount & { unverifiedRemaining: number }> {
  const [total] = await tx.$queryRaw<
    (Omit<StockAccount, 'shortage' | 'remaining'> & {
      remaining: number;
      unverified_remaining: number;
    })[]
  >`
    SELECT coalesce(sum(quantity) FILTER (WHERE kind = 'sent'), 0)::int AS sent,
           coalesce(sum(quantity) FILTER (WHERE kind = 'received'), 0)::int AS received,
           coalesce(sum(quantity) FILTER (WHERE kind = 'distributed'), 0)::int AS distributed,
           coalesce(sum(quantity) FILTER (WHERE kind = 'damaged'), 0)::int AS damaged,
           (SELECT coalesce(sum(quantity), 0)::int FROM stock_remainders
             WHERE project_id = ${projectId}::uuid AND verified_at IS NOT NULL) AS remaining,
           (SELECT coalesce(sum(quantity), 0)::int FROM stock_remainders
             WHERE project_id = ${projectId}::uuid AND verified_at IS NULL) AS unverified_remaining
      -- the movements' figures of stock_balances, summed from this project's rows only
      FROM stock_movements
     WHERE project_id = ${projectId}::uuid AND item = ${PACKAGE_ITEM}`;
  const [shortage] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(DISTINCT application_id)::int AS n FROM activities
     WHERE project_id = ${projectId}::uuid AND type = 'distribution' AND outcome = 'shortage'`;
  const { unverified_remaining: unverifiedRemaining, ...cells } = total!;
  return { ...cells, shortage: shortage?.n ?? 0, unverifiedRemaining };
}

/**
 * The close guard of a distribution project's stock: an account balanced by verified figures
 * passes; a difference passes only with the PM's reason, which is audited with the figures and raises the
 * unbalanced-stock alert (an alert still open from an earlier close absorbs the repeat).
 */
export async function balanceAtClose(
  tx: Tx,
  audit: AuditWriter,
  alerts: AlertsService,
  input: { projectId: string; actor: string; reason?: string },
): Promise<void> {
  const account = await projectAccountAtClose(tx, input.projectId);
  const { difference, balanced } = stockBalance(account);
  if (balanced) return;
  if (!input.reason) throw new ApiError('stock.unbalanced', 409, { difference });
  const figures = {
    projectId: input.projectId,
    sent: account.sent,
    distributed: account.distributed,
    remaining: account.remaining,
    damaged: account.damaged,
    unverifiedRemaining: account.unverifiedRemaining,
    difference,
  };
  await audit.record(tx, {
    action: 'stock.difference_accepted',
    entityType: 'project',
    entityId: input.projectId,
    new: figures,
    reason: input.reason,
  });
  await alerts.raise(tx, {
    kind: 'stock_unbalanced',
    projectId: input.projectId,
    subject: { type: 'project', id: input.projectId },
    details: { difference },
    actorId: input.actor,
  });
}

/**
 * At a distribution project's close, every package given that never completed its application
 * (its photos never came) posts its cost now, and the Monitoring Team hears once of the packages
 * given without their photos. Runs before the applications close, while they are still in
 * implementation. Answers how many posted.
 */
export async function settleDistributionsAtClose(
  tx: Tx,
  alerts: AlertsService,
  input: { projectId: string; actor: string },
): Promise<number> {
  const given = await tx.application.findMany({
    where: {
      projectId: input.projectId,
      status: 'implementation',
      outcome: { in: [...HANDOVER_OUTCOMES] },
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  let posted = 0;
  let withoutPhoto = 0;
  for (const { id } of given) {
    if (await postDistributionCost(tx, id, input.actor)) posted += 1;
    if (!(await photosRequiredPresent(tx, id))) withoutPhoto += 1;
  }
  if (withoutPhoto)
    await alerts.raise(tx, {
      kind: 'distribution_without_photo',
      projectId: input.projectId,
      subject: { type: 'project', id: input.projectId },
      details: { applications: withoutPhoto },
      actorId: input.actor,
    });
  return posted;
}

/**
 * The stock account of a distribution project: the office reads the account of each volunteer of its areas and their sum; the volunteer reads the
 * own account and writes what remains and what was done with it, until an RPM or a Project
 * Executive of the area verifies the figure, which settles it.
 */
export class StockAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly projects: ProjectsService,
    private readonly projectVolunteers: ProjectVolunteersService,
    private readonly clock: Clock,
  ) {}

  private refuse(viewer: ProjectViewer): never {
    this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.denied', 403);
  }

  /** The office's project, read through the caller's reach, never a volunteer's. */
  private async visibleProject(viewer: ProjectViewer, projectId: string) {
    if (viewer.principal.kind === 'volunteer') this.refuse(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    if (!('programId' in project)) this.refuse(viewer);
    return project;
  }

  /** The office's project and the volunteers of it the caller reaches. */
  private async officeProject(db: Tx, viewer: ProjectViewer, projectId: string) {
    const project = await this.visibleProject(viewer, projectId);
    const reachable = await this.projectVolunteers.reachable(db, viewer, project);
    return { project, reachable };
  }

  /**
   * The accounts of the project's volunteers in the caller's areas, and their sum, read within the
   * list time limit: a read the database cannot answer in time answers 503 `server.busy`.
   */
  async ofProject(viewer: ProjectViewer, projectId: string) {
    // the project is read first, so the bounded read holds one connection only
    const project = await this.visibleProject(viewer, projectId);
    return boundedRead(this.prisma, async (tx) => {
      const reachable = await this.projectVolunteers.reachable(tx, viewer, project);
      const assigned = await tx.projectVolunteer.findMany({
        where: { AND: [{ projectId }, reachable] },
        select: { volunteerId: true },
        distinct: ['volunteerId'],
      });
      const volunteers = await accountsOf(
        tx,
        projectId,
        assigned.map((a) => a.volunteerId),
      );
      const total = sumStockAccounts(volunteers);
      return {
        total: { ...total, ...stockBalance(total) },
        volunteers,
      };
    });
  }

  /** The caller's working assignment on the project, which the own account waits for. */
  private async ownVolunteer(db: Tx, principal: Principal, projectId: string): Promise<string> {
    const assignment = await db.projectVolunteer.findFirst({
      where: { ...WORKING_ASSIGNMENT, projectId, volunteer: { userId: principal.userId } },
      select: { volunteerId: true },
    });
    if (!assignment) throw new ApiError('permission.not_found', 404);
    return assignment.volunteerId;
  }

  private async one(db: Tx, projectId: string, volunteerId: string): Promise<VolunteerStock> {
    const [stock] = await accountsOf(db, projectId, [volunteerId]);
    return stock!;
  }

  /** The caller's own account on a project they work on. */
  async own(principal: Principal, projectId: string): Promise<VolunteerStock> {
    const volunteerId = await this.ownVolunteer(this.prisma, principal, projectId);
    return this.one(this.prisma, projectId, volunteerId);
  }

  /**
   * Packages are counted and settled while the project runs or closes, not after. The project's
   * row is shared-locked, so a figure written or verified and the close's balance never cross:
   * the close holds the row for update.
   */
  private async assertAtWork(tx: Tx, projectId: string): Promise<void> {
    const [project] = await tx.$queryRaw<{ status: string }[]>`
      SELECT status FROM projects WHERE id = ${projectId}::uuid FOR SHARE`;
    if (!project || !AT_WORK_STATUSES.includes(projectStatusOf(project.status)))
      throw new ApiError('workflow.guard.project_active', 409);
  }

  /**
   * The volunteer writes or changes the own remaining figure, with what was done with it. A
   * change carries the version it read; a verified figure no longer changes.
   */
  async report(
    principal: Principal,
    projectId: string,
    ifMatch: string | undefined,
    body: Remainder,
  ): Promise<VolunteerStock> {
    const actor = principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const volunteerId = await this.ownVolunteer(tx, principal, projectId);
      await this.assertAtWork(tx, projectId);
      await lockStock(tx, projectId, volunteerId);
      const kept = await tx.stockRemainder.findUnique({
        where: { projectId_volunteerId: { projectId, volunteerId } },
        select: { id: true, quantity: true, note: true, verifiedAt: true, updatedAt: true },
      });
      if (kept?.verifiedAt) throw new ApiError('stock.remainder_verified', 409);
      if (kept)
        assertVersion(ifMatch, (await this.one(tx, projectId, volunteerId)).remainder!.version);
      const now = this.clock.now();
      const note = body.note ?? null;
      const id = kept?.id ?? uuidv7();
      if (kept)
        await tx.stockRemainder.update({
          where: { id },
          data: {
            quantity: body.quantity,
            note,
            reportedBy: actor,
            reportedAt: now,
            updatedBy: actor,
          },
        });
      else
        await tx.stockRemainder.create({
          data: {
            id,
            projectId,
            volunteerId,
            quantity: body.quantity,
            note,
            reportedBy: actor,
            reportedAt: now,
            createdBy: actor,
            updatedBy: actor,
          },
        });
      await this.audit.record(tx, {
        action: 'stock.remainder_reported',
        entityType: 'stock_remainder',
        entityId: id,
        old: kept ? { quantity: kept.quantity, note: kept.note } : undefined,
        new: { projectId, volunteerId, quantity: body.quantity, note },
      });
      return this.one(tx, projectId, volunteerId);
    });
  }

  /**
   * An RPM or a Project Executive of the volunteer's area verifies the remaining figure they read,
   * which settles it; the audit keeps the account as it stood.
   */
  async verify(
    viewer: ProjectViewer,
    projectId: string,
    volunteerId: string,
    ifMatch: string | undefined,
  ): Promise<VolunteerStock> {
    const actor = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const { reachable } = await this.officeProject(tx, viewer, projectId);
      const reached = await tx.projectVolunteer.count({
        where: { AND: [{ projectId, volunteerId }, reachable] },
      });
      if (!reached) this.refuse(viewer);
      await this.assertAtWork(tx, projectId);
      await lockStock(tx, projectId, volunteerId);
      const kept = await tx.stockRemainder.findUnique({
        where: { projectId_volunteerId: { projectId, volunteerId } },
        select: { id: true, verifiedAt: true, updatedAt: true },
      });
      if (!kept) throw new ApiError('stock.no_remainder', 409);
      if (kept.verifiedAt) throw new ApiError('stock.remainder_verified', 409);
      assertVersion(ifMatch, (await this.one(tx, projectId, volunteerId)).remainder!.version);
      await tx.stockRemainder.update({
        where: { id: kept.id },
        data: { verifiedBy: actor, verifiedAt: this.clock.now(), updatedBy: actor },
      });
      const stock = await this.one(tx, projectId, volunteerId);
      await this.audit.record(tx, {
        action: 'stock.remainder_verified',
        entityType: 'stock_remainder',
        entityId: kept.id,
        new: {
          projectId,
          volunteerId,
          sent: stock.sent,
          received: stock.received,
          distributed: stock.distributed,
          remaining: stock.remaining,
          damaged: stock.damaged,
          difference: stock.difference,
        },
      });
      return stock;
    });
  }
}
