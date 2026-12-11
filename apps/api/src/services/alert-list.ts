import { formatBenNo } from '@css/shared/beneficiaries';
import {
  ALERT_FIGURES,
  type AlertFigure,
  type AlertKind,
  type AlertSeverity,
  type AlertsQuery,
  type AlertStatus,
  BUDGET_ALERT_KIND,
  closesByHand,
} from '@css/shared/projects';
import type { EffectiveAccess } from '../access/effective.js';
import { alertWhere, beneficiaryWhere, holdsPermission, projectWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import { boundedRead } from '../core/bounded-read.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { loadUploadRecord, scopeReachesRecord } from '../files/records.js';
import { ApiError } from '../i18n/api-error.js';
import type { ProjectViewer } from './projects.js';

/** The permission that reads the alerts. */
const READ_PERMISSION = 'monitoring.view';
/** The permission that closes an alert by hand. */
const CLOSE_PERMISSION = 'monitoring.alert.close';
/** The permission that reads a session's budget, and with it the alert about its use. */
const BUDGET_PERMISSION = 'budget.view';
/** The permission that opens a person's profile. */
const PROFILE_PERMISSION = 'beneficiary.view_all';
/** The permission a photo of a damaged row is added under, from its alert as from the phone. */
const UPLOAD_PERMISSION = 'file.upload';
/** A session takes no new file once it is closed. */
const TAKES_FILES = new Set(['active', 'closing']);
const RESOLVED = 'resolved';

const ALERT = {
  id: true,
  kind: true,
  severity: true,
  status: true,
  subjectType: true,
  subjectId: true,
  details: true,
  raisedAt: true,
  updatedAt: true,
  resolvedAt: true,
  resolutionNote: true,
  project: { select: { id: true, code: true, year: true, nameBn: true, nameEn: true } },
  location: { select: { id: true, level: true, nameBn: true, nameEn: true } },
  resolvedByRef: { select: { id: true, displayName: true } },
} as const satisfies Prisma.AlertSelect;
type AlertRow = Prisma.AlertGetPayload<{ select: typeof ALERT }>;

/** A person an alert about repeated attempts concerns, for a reader who may open the profile. */
export interface AlertPerson {
  beneficiaryId: string;
  benNo: string;
  name: string;
}

/** An alert as its readers meet it. */
export interface AlertView {
  id: string;
  kind: AlertKind;
  severity: AlertSeverity;
  status: AlertStatus;
  project: { id: string; code: string; year: number; name: { bn: string; en: string } };
  /** The area the alert lies in; none for an alert about the whole session. */
  area: { id: string; level: string; name: { bn: string; en: string } } | null;
  /** The volunteer the alert is about, where it is about one. */
  volunteer: { id: string; name: string } | null;
  /** What the alert found, in numbers. */
  figures: Partial<Record<AlertFigure, number>>;
  /** The people of repeated attempts the reader may open; null for every other kind. */
  people: AlertPerson[] | null;
  /**
   * The photo of damaged goods: the row it belongs to, whether it has come, and whether the reader
   * may add it now; null for every other kind.
   */
  photos: { activityId: string; in: boolean; mayAdd: boolean } | null;
  raisedAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string } | null;
  resolutionNote: string | null;
  /** A person closes the kind with a comment; the system closes the others. */
  byHand: boolean;
  /** The reader may close this alert now. */
  mayClose: boolean;
  /** The version a close carries back in `If-Match`. */
  version: string;
}

const detailsOf = (row: { details: Prisma.JsonValue }): Record<string, unknown> =>
  row.details && typeof row.details === 'object' && !Array.isArray(row.details) ? row.details : {};

function figuresOf(details: Record<string, unknown>): Partial<Record<AlertFigure, number>> {
  const figures: Partial<Record<AlertFigure, number>> = {};
  for (const name of ALERT_FIGURES) {
    // eslint-disable-next-line security/detect-object-injection -- a name of the fixed list
    const value = details[name];
    // eslint-disable-next-line security/detect-object-injection -- a name of the fixed list
    if (typeof value === 'number' && Number.isFinite(value)) figures[name] = value;
  }
  return figures;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const profilesOf = (details: Record<string, unknown>): string[] =>
  Array.isArray(details.beneficiaryIds)
    ? details.beneficiaryIds.filter((id): id is string => typeof id === 'string' && UUID.test(id))
    : [];

const isOpen = (row: { status: string }) => row.status !== RESOLVED;

/** What a reader holds beside the alerts themselves. */
interface Reader {
  principal: Principal;
  access: EffectiveAccess;
}

/**
 * The monitoring alerts as their readers meet them (docs/BUSINESS_RULES.md, "monitoring alerts"):
 * the list of one session and the list across the sessions, the close by hand and the count of
 * the My Work home. A reader of the whole session (its program's PM, the global roles) reads all
 * its alerts; an RPM reads those of their areas and inside them, and the ones about the whole
 * session. The alert about the budget's use is shown, counted and closed only with the budget of
 * its session, and the people of repeated attempts only to a reader who may open their profiles.
 */
export class AlertListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly clock: Clock,
  ) {}

  /** A volunteer never reads or closes an alert, whatever was given to them on a project. */
  private refuseVolunteer(viewer: ProjectViewer): void {
    if (viewer.principal.kind !== 'volunteer') return;
    this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.denied', 403);
  }

  /** The caller's scope for a second permission, or null when they do not hold it at all. */
  private async scopeOf(reader: Reader, permission: string, entity: string, db: Tx) {
    if (!holdsPermission(permission, reader.access.grants)) return null;
    return this.access.scopeFor(reader.principal, reader.access, permission, entity, db);
  }

  /** The alert about a budget only on the sessions whose budget the reader holds. */
  private async withBudget(reader: Reader, db: Tx): Promise<Prisma.AlertWhereInput> {
    const budget = await this.scopeOf(reader, BUDGET_PERMISSION, 'project', db);
    const others: Prisma.AlertWhereInput = { kind: { not: BUDGET_ALERT_KIND } };
    if (!budget) return others;
    const sessions = projectWhere(budget);
    // a reader of every budget: an empty filter would drop out of the OR and leave only the others
    if (!Object.keys(sessions).length) return {};
    return { OR: [others, { project: sessions }] };
  }

  /** The alerts a scope of the reader reaches, the budget's only with the budget. */
  private async reached(
    viewer: ProjectViewer,
    reader: Reader,
    db: Tx,
  ): Promise<Prisma.AlertWhereInput> {
    return { AND: [alertWhere(viewer.scope), await this.withBudget(reader, db)] };
  }

  /**
   * The alerts a reader reaches: of one session, which must be inside the reach, or across the
   * sessions, where a session outside the reach simply has none.
   */
  async list(viewer: ProjectViewer, query: AlertsQuery, projectId?: string) {
    this.refuseVolunteer(viewer);
    // a list across the sessions: a read the database cannot answer in time answers busy
    return boundedRead(this.prisma, async (tx) => {
      if (projectId) await this.access.findProject(viewer.scope, projectId, { id: true }, tx);
      const reader = {
        principal: viewer.principal,
        access: await this.access.load(viewer.principal.userId, tx),
      };
      const session = projectId ?? query.projectId;
      const where: Prisma.AlertWhereInput = {
        AND: [
          await this.reached(viewer, reader, tx),
          query.status === RESOLVED ? { status: RESOLVED } : { status: { not: RESOLVED } },
          ...(session ? [{ projectId: session }] : []),
          ...(query.kind ? [{ kind: query.kind }] : []),
        ],
      };
      const [total, rows] = await Promise.all([
        tx.alert.count({ where }),
        tx.alert.findMany({
          where,
          select: ALERT,
          // the open ones by when they opened, the closed ones by when they closed
          orderBy:
            query.status === RESOLVED
              ? [{ resolvedAt: 'desc' }, { id: 'desc' }]
              : [{ raisedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
      ]);
      return { rows: await this.views(tx, reader, rows), total };
    });
  }

  /** The open alerts inside the reader's reach, for the My Work home; none for a volunteer. */
  async openCount(principal: Principal, access: EffectiveAccess): Promise<number> {
    if (principal.kind === 'volunteer') return 0;
    const reader = { principal, access };
    const scope = await this.scopeOf(reader, READ_PERMISSION, 'project', this.prisma);
    if (!scope) return 0;
    return this.prisma.alert.count({
      where: {
        AND: [
          alertWhere(scope),
          await this.withBudget(reader, this.prisma),
          { status: { not: RESOLVED } },
        ],
      },
    });
  }

  /**
   * Closes an alert about something that happened, with the closer's comment. An alert the
   * closer does not reach does not exist; a kind whose cause ends by itself is left to the
   * system, which would open it again the next night while the cause stands.
   */
  async close(
    viewer: ProjectViewer,
    alertId: string,
    ifMatch: string | undefined,
    comment: string,
  ): Promise<AlertView> {
    this.refuseVolunteer(viewer);
    return this.prisma.$transaction(async (tx) => {
      const reader = {
        principal: viewer.principal,
        access: await this.access.load(viewer.principal.userId, tx),
      };
      const found = await tx.alert.findFirst({
        where: { AND: [{ id: alertId }, await this.reached(viewer, reader, tx)] },
        select: { id: true, kind: true, status: true, updatedAt: true, projectId: true },
      });
      if (!found) {
        this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      if (!closesByHand(found.kind as AlertKind)) throw new ApiError('alert.closes_itself', 409);
      assertIfMatch(ifMatch, found.updatedAt);
      // the condition decides between two closers who read the same version, and refuses a
      // close of figures the scan changed since the closer read them; the stored time is finer
      // than the one read, so the version is the millisecond it lies in
      const closed = await tx.alert.updateMany({
        where: {
          id: alertId,
          status: { not: RESOLVED },
          updatedAt: { gte: found.updatedAt, lt: new Date(found.updatedAt.getTime() + 1) },
        },
        data: {
          status: RESOLVED,
          resolvedAt: this.clock.now(),
          resolvedBy: viewer.principal.userId,
          resolutionNote: comment,
        },
      });
      if (!closed.count) {
        const now = await tx.alert.findUnique({ where: { id: alertId }, select: { status: true } });
        if (now && isOpen(now)) throw new ApiError('conflict.stale_version', 412);
        throw new ApiError('alert.already_closed', 409);
      }
      // the audit names the alert and its session, never the people it concerns
      await this.audit.record(tx, {
        action: 'alert.closed',
        entityType: 'alert',
        entityId: alertId,
        old: { status: 'open' },
        new: { status: RESOLVED, kind: found.kind, projectId: found.projectId },
        reason: comment,
        actorUserId: viewer.principal.userId,
      });
      const row = await tx.alert.findUniqueOrThrow({ where: { id: alertId }, select: ALERT });
      const [view] = await this.views(tx, reader, [row]);
      return view!;
    });
  }

  /** The rows as the reader meets them: named, with the people they may open and what they may do. */
  private async views(tx: Tx, reader: Reader, rows: AlertRow[]): Promise<AlertView[]> {
    if (!rows.length) return [];
    const volunteerIds = rows.filter((r) => r.subjectType === 'volunteer').map((r) => r.subjectId!);
    const [volunteers, people, closable, photos] = await Promise.all([
      volunteerIds.length
        ? tx.volunteer.findMany({
            where: { id: { in: volunteerIds } },
            select: { id: true, user: { select: { displayName: true } } },
          })
        : [],
      this.people(tx, reader, rows),
      this.closable(tx, reader, rows),
      this.photos(tx, reader, rows),
    ]);
    const names = new Map(volunteers.map((v) => [v.id, v.user.displayName]));
    return rows.map((row) => {
      const kind = row.kind as AlertKind;
      const details = detailsOf(row);
      const project = row.project!;
      return {
        id: row.id,
        kind,
        severity: row.severity as AlertSeverity,
        status: isOpen(row) ? 'open' : RESOLVED,
        project: {
          id: project.id,
          code: project.code,
          year: project.year,
          name: { bn: project.nameBn, en: project.nameEn },
        },
        area: row.location
          ? {
              id: row.location.id,
              level: row.location.level,
              name: { bn: row.location.nameBn, en: row.location.nameEn },
            }
          : null,
        volunteer:
          row.subjectType === 'volunteer' && names.has(row.subjectId!)
            ? { id: row.subjectId!, name: names.get(row.subjectId!)! }
            : null,
        figures: figuresOf(details),
        people: people.get(row.id) ?? null,
        photos: photos.get(row.id) ?? null,
        raisedAt: row.raisedAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
        resolvedBy: row.resolvedByRef
          ? { id: row.resolvedByRef.id, name: row.resolvedByRef.displayName }
          : null,
        resolutionNote: row.resolutionNote,
        byHand: closesByHand(kind),
        mayClose: closable.has(row.id),
        version: etagOf(row.updatedAt),
      };
    });
  }

  /**
   * The photo part of the alerts about damaged goods. A photo still missing on an open alert may
   * be added by a reader whose upload reaches the row, as the upload itself decides, on a session
   * still open; only those rows are looked up, one by one, which a page of open alerts keeps few.
   */
  private async photos(
    tx: Tx,
    reader: Reader,
    rows: AlertRow[],
  ): Promise<Map<string, NonNullable<AlertView['photos']>>> {
    const result = new Map<string, NonNullable<AlertView['photos']>>();
    const damaged = rows.filter((r) => r.kind === 'damaged_goods' && r.subjectType === 'activity');
    if (!damaged.length) return result;
    const missing = damaged.filter((r) => isOpen(r) && detailsOf(r).photosIn !== true);
    const scope = missing.length
      ? await this.scopeOf(reader, UPLOAD_PERMISSION, 'project', tx)
      : null;
    for (const row of damaged) {
      const arrived = detailsOf(row).photosIn === true;
      let mayAdd = false;
      if (!arrived && scope && isOpen(row)) {
        const record = await loadUploadRecord(tx, 'activity', row.subjectId!);
        mayAdd = Boolean(
          record &&
          TAKES_FILES.has(record.projectStatus) &&
          (await scopeReachesRecord(tx, scope, record)),
        );
      }
      result.set(row.id, { activityId: row.subjectId!, in: arrived, mayAdd });
    }
    return result;
  }

  /** The open alerts of a kind a person closes that the reader's close permission reaches. */
  private async closable(tx: Tx, reader: Reader, rows: AlertRow[]): Promise<Set<string>> {
    const ids = rows.filter((r) => isOpen(r) && closesByHand(r.kind as AlertKind)).map((r) => r.id);
    if (!ids.length || reader.principal.kind === 'volunteer') return new Set();
    const scope = await this.scopeOf(reader, CLOSE_PERMISSION, 'project', tx);
    if (!scope) return new Set();
    const reached = await tx.alert.findMany({
      where: { AND: [{ id: { in: ids } }, alertWhere(scope)] },
      select: { id: true },
    });
    return new Set(reached.map((r) => r.id));
  }

  /**
   * The people of the alerts about repeated attempts, by alert: each profile the alert names,
   * read through the profile that was kept where it was merged since, and only those the reader
   * may open. The others stay a number in the alert's count.
   */
  private async people(
    tx: Tx,
    reader: Reader,
    rows: AlertRow[],
  ): Promise<Map<string, AlertPerson[]>> {
    const named = new Map(
      rows
        .filter((r) => r.kind === 'identity_attempts')
        .map((r) => [r.id, profilesOf(detailsOf(r))]),
    );
    const result = new Map<string, AlertPerson[]>([...named.keys()].map((id) => [id, []]));
    const ids = [...new Set([...named.values()].flat())];
    if (!ids.length) return result;
    const scope = await this.scopeOf(reader, PROFILE_PERMISSION, 'beneficiary', tx);
    if (!scope) return result;
    const kept = await tx.$queryRaw<{ start: string; id: string }[]>`
      WITH RECURSIVE kept(start, id, merged_into_id) AS (
        SELECT b.id, b.id, b.merged_into_id FROM beneficiaries b WHERE b.id = ANY(${ids}::uuid[])
        UNION ALL
        SELECT k.start, b.id, b.merged_into_id FROM kept k
          JOIN beneficiaries b ON b.id = k.merged_into_id
      )
      SELECT start, id FROM kept WHERE merged_into_id IS NULL`;
    const keptOf = new Map(kept.map((k) => [k.start, k.id]));
    const profiles = await tx.beneficiary.findMany({
      where: { AND: [{ id: { in: [...new Set(keptOf.values())] } }, beneficiaryWhere(scope)] },
      select: { id: true, benNo: true, name: true },
    });
    const open = new Map(profiles.map((p) => [p.id, p]));
    for (const [alertId, profileIds] of named) {
      const seen = new Set<string>();
      for (const id of profileIds) {
        const profile = open.get(keptOf.get(id) ?? '');
        if (!profile || seen.has(profile.id)) continue;
        seen.add(profile.id);
        result.get(alertId)!.push({
          beneficiaryId: profile.id,
          benNo: formatBenNo(profile.benNo),
          name: profile.name,
        });
      }
    }
    return result;
  }
}
