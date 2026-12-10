import {
  AREA_LEVELS,
  type AreaLevel,
  type DashboardFilter,
  type DashboardTableQuery,
  FUNNEL_STATES,
  narrowestArea,
} from '@css/shared/projects';
import { NOT_DISTRIBUTED } from '@css/shared/distribution';
import { UNCOUNTED_STATES } from '@css/shared/volunteers';
import { applicationWhere, projectWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import { boundedRead } from '../core/bounded-read.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ProjectVolunteersService } from './project-volunteers.js';
import type { ProjectViewer } from './projects.js';

/** The component whose presence gives a session its distribution figures. */
const DISTRIBUTION = 'distribution';
/** The outcomes of a package not given whole on its day: the rest, or all of it, comes later. */
const WAITING_OUTCOMES = ['partial', 'later', 'absent'];

/**
 * An application whose work is complete: the package given with its photos, or the work of
 * another kind of project finished. A session's close closes it and keeps where it stood.
 */
const COMPLETED: Prisma.ApplicationWhereInput = {
  OR: [{ status: 'completed' }, { status: 'closed', closedFromStatus: 'completed' }],
};
const APPROVED: Prisma.ApplicationWhereInput = { approvedAt: { not: null } };

type Place = { level: AreaLevel; id: string };
type Applications = Prisma.ApplicationWhereInput;
type Assignments = Prisma.ProjectVolunteerWhereInput;

/** The applications placed in a location of the filter, by the level the location has. */
function applicationsAt(place: Place): Applications {
  switch (place.level) {
    case 'division':
      return { district: { parentId: place.id } };
    case 'district':
      return { districtId: place.id };
    case 'upazila':
      return { union: { parentId: place.id } };
    case 'union':
      return { unionId: place.id };
  }
}

/**
 * The volunteers of a session who work in a location: by the area their assignment names, and
 * below an area by where the volunteer lives, since an assignment never names an upazila or a
 * union.
 */
function assignmentsAt(place: Place): Assignments {
  switch (place.level) {
    case 'division':
      return {
        OR: [{ regionLocationId: place.id }, { regionLocation: { parentId: place.id } }],
      };
    case 'district':
      return { OR: [{ regionLocationId: place.id }, { volunteer: { districtId: place.id } }] };
    case 'upazila':
      return { volunteer: { upazilaId: place.id } };
    case 'union':
      return { volunteer: { unionId: place.id } };
  }
}

/** What `assignmentsAt` asks about, read from one assignment. */
const ASSIGNED_PLACES = {
  regionLocationId: true,
  regionLocation: { select: { parentId: true } },
  volunteer: { select: { districtId: true, upazilaId: true, unionId: true } },
} as const;
type AssignedPlaces = Prisma.ProjectVolunteerGetPayload<{ select: typeof ASSIGNED_PLACES }>;

/** The rule of `assignmentsAt`, asked of an assignment that was read. */
function worksAt(place: Place, a: AssignedPlaces): boolean {
  switch (place.level) {
    case 'division':
      return a.regionLocationId === place.id || a.regionLocation.parentId === place.id;
    case 'district':
      return a.regionLocationId === place.id || a.volunteer.districtId === place.id;
    case 'upazila':
      return a.volunteer.upazilaId === place.id;
    case 'union':
      return a.volunteer.unionId === place.id;
  }
}

const isLevel = (level: string): level is AreaLevel =>
  (AREA_LEVELS as readonly string[]).includes(level);

/** Each location with itself and every location above it. */
async function withAncestors(tx: Tx, ids: readonly string[]): Promise<Map<string, Set<string>>> {
  const chains = new Map(ids.map((id) => [id, new Set([id])]));
  if (!ids.length) return chains;
  const rows = await tx.$queryRaw<{ id: string; ancestor: string }[]>`
    WITH RECURSIVE up(id, ancestor) AS (
      SELECT l.id, l.parent_id FROM locations l
       WHERE l.id = ANY(${[...ids]}::uuid[]) AND l.parent_id IS NOT NULL
      UNION
      SELECT up.id, l.parent_id FROM up JOIN locations l ON l.id = up.ancestor
       WHERE l.parent_id IS NOT NULL
    )
    SELECT id, ancestor FROM up`;
  for (const r of rows) chains.get(r.id)?.add(r.ancestor);
  return chains;
}

/** What a reader reaches of one session. */
interface Reach {
  project: { id: string; programId: string; status: string; distribution: boolean };
  /** The whole session, or only the reader's areas of it. */
  whole: boolean;
  /** The reader's areas of the session; every area of it for a reader of the whole. */
  areas: string[];
  /** The counted applications of the session the reader reaches. */
  applications: Applications;
  /** The volunteers at work on the session the reader reaches. */
  assignments: Assignments;
}

const LOCATION = { id: true, level: true, nameBn: true, nameEn: true } as const;
type LocationRow = { id: string; level: string; nameBn: string; nameEn: string };
const label = (l: { nameBn: string; nameEn: string }) => ({ bn: l.nameBn, en: l.nameEn });

/**
 * The work figures of the project dashboard (docs/BUSINESS_RULES.md, "the project dashboard"):
 * every count of a session's applications, distribution, areas and volunteers comes from here,
 * inside what the reader reaches. A reader of the whole session (its program's PM, the global
 * roles) counts all of it; an RPM and a Project Executive count their areas of it, and the area
 * filter only narrows that. The money and the stock keep their own services.
 */
export class ProjectDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly projectVolunteers: ProjectVolunteersService,
  ) {}

  /** The session and the reader's reach of it; a session outside the reach does not exist. */
  private async reach(tx: Tx, viewer: ProjectViewer, projectId: string): Promise<Reach> {
    // a volunteer never reads the dashboard, whatever was given to them on a project
    if (viewer.principal.kind === 'volunteer') {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
      throw new ApiError('permission.denied', 403);
    }
    const found = await tx.project.findFirst({
      where: { AND: [projectWhere(viewer.scope), { id: projectId }] },
      select: {
        id: true,
        programId: true,
        status: true,
        projectComponentsProject: {
          where: { componentKey: DISTRIBUTION, enabled: true },
          select: { id: true },
        },
      },
    });
    if (!found) throw new ApiError('permission.not_found', 404);
    const project = {
      id: found.id,
      programId: found.programId,
      status: found.status,
      distribution: found.projectComponentsProject.length > 0,
    };
    const i = viewer.scope.instances;
    // the route's scope is of projects; the applications are filtered by the same permission's
    const scope = await this.access.scopeFor(
      viewer.principal,
      await this.access.load(viewer.principal.userId, tx),
      viewer.scope.permission,
      'application',
      tx,
    );
    const whole =
      i.global || i.programIds.includes(project.programId) || i.projectIds.includes(project.id);
    return {
      project,
      whole,
      areas: await this.projectVolunteers.callerAreas(tx, viewer, project),
      applications: {
        AND: [
          { projectId, deletedAt: null, status: { notIn: [...UNCOUNTED_STATES] } },
          applicationWhere(scope),
        ],
      },
      // a reader of the whole session counts every volunteer at work on it, as its summary does
      assignments: whole
        ? { projectId, endedAt: null }
        : {
            AND: [
              { projectId, endedAt: null },
              await this.projectVolunteers.reachable(tx, viewer, project),
            ],
          },
    };
  }

  /** The applications by state, the distribution figures and the volunteers at work. */
  async figures(viewer: ProjectViewer, projectId: string, filter: DashboardFilter) {
    return boundedRead(this.prisma, async (tx) => {
      const reach = await this.reach(tx, viewer, projectId);
      const place = narrowestArea(filter);
      const where: Applications = place
        ? { AND: [reach.applications, applicationsAt(place)] }
        : reach.applications;
      const assignments: Assignments = place
        ? { AND: [reach.assignments, assignmentsAt(place)] }
        : reach.assignments;
      const groups = await tx.application.groupBy({
        by: ['status', 'outcome', 'closedFromStatus'],
        where,
        _count: { _all: true },
      });
      const count = (pick: (g: (typeof groups)[number]) => boolean) =>
        groups.reduce((total, g) => total + (pick(g) ? g._count._all : 0), 0);
      /** Where an application stood before the session's close closed it. */
      const stood = (g: (typeof groups)[number]) =>
        g.status === 'closed' ? g.closedFromStatus : g.status;
      const leads = await tx.volunteerTeam.groupBy({
        by: ['leadVolunteerId'],
        where: {
          projectId,
          removedAt: null,
          leadVolunteer: { projectVolunteersVolunteer: { some: assignments } },
        },
      });
      return {
        projectId,
        status: reach.project.status,
        reach: reach.whole ? ('whole' as const) : ('area' as const),
        applications: count(() => true),
        approved: await tx.application.count({ where: { AND: [where, APPROVED] } }),
        funnel: FUNNEL_STATES.map((state) => ({
          state,
          count: count((g) => g.status === state),
        })),
        waitlisted: count((g) => g.status === 'waitlisted'),
        rejected: count((g) => g.status === 'rejected'),
        distribution: reach.project.distribution
          ? {
              distributed: count((g) => stood(g) === 'completed'),
              photosMissing: count(
                (g) => g.outcome === 'distributed' && stood(g) === 'implementation',
              ),
              absentOrLater: count(
                (g) => g.outcome !== null && WAITING_OUTCOMES.includes(g.outcome),
              ),
              notDistributed: count((g) => g.outcome === NOT_DISTRIBUTED),
            }
          : null,
        volunteers: {
          active: await tx.projectVolunteer.count({ where: assignments }),
          teams: leads.length,
        },
      };
    });
  }

  /**
   * The places the area table lists: the reader's areas of the session, or under a filter the
   * places one level below it (a union stands alone). A reader of a part of the session is shown
   * only the places inside their areas, or around one of them.
   */
  private async places(tx: Tx, reach: Reach, place: Place | null): Promise<LocationRow[]> {
    const where: Prisma.LocationWhereInput = !place
      ? { id: { in: reach.areas } }
      : place.level === 'union'
        ? { id: place.id, level: 'union' }
        : { parentId: place.id };
    const found = await tx.location.findMany({
      where,
      select: LOCATION,
      orderBy: [{ nameEn: 'asc' }, { id: 'asc' }],
    });
    const listed = found.filter((l) => isLevel(l.level));
    if (reach.whole || !place) return listed;
    const chains = await withAncestors(tx, [...listed.map((l) => l.id), ...reach.areas]);
    return listed.filter((l) =>
      reach.areas.some((area) => chains.get(l.id)?.has(area) || chains.get(area)?.has(l.id)),
    );
  }

  /**
   * The applications of each listed place among `where`. A division that is an area of the
   * session counts the applications placed in it at submission (the region an application keeps
   * is its division), so the areas add up to the session; every other place, an area of the
   * session at a district or below included, counts by its own level.
   */
  private async perPlace(
    tx: Tx,
    where: Applications,
    places: readonly LocationRow[],
    sessionAreas: ReadonlySet<string>,
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const add = (id: string, n: number) => counts.set(id, (counts.get(id) ?? 0) + n);
    const isRegion = (p: LocationRow) => p.level === 'division' && sessionAreas.has(p.id);
    const of = (level: string) =>
      places.filter((p) => !isRegion(p) && p.level === level).map((p) => p.id);
    const regions = places.filter(isRegion).map((p) => p.id);
    if (regions.length)
      for (const g of await tx.application.groupBy({
        by: ['regionLocationId'],
        where: { AND: [where, { regionLocationId: { in: regions } }] },
        _count: { _all: true },
      }))
        add(g.regionLocationId, g._count._all);
    const districts = of('district');
    const divisions = of('division');
    if (districts.length || divisions.length) {
      // a division that is no area of the session counts the districts under it
      const under = divisions.length
        ? await tx.location.findMany({
            where: { parentId: { in: divisions }, level: 'district' },
            select: { id: true, parentId: true },
          })
        : [];
      const parent = new Map(under.map((d) => [d.id, d.parentId!]));
      for (const g of await tx.application.groupBy({
        by: ['districtId'],
        where: { AND: [where, { districtId: { in: [...districts, ...parent.keys()] } }] },
        _count: { _all: true },
      })) {
        if (districts.includes(g.districtId)) add(g.districtId, g._count._all);
        const division = parent.get(g.districtId);
        if (division) add(division, g._count._all);
      }
    }
    const unions = of('union');
    const upazilas = of('upazila');
    if (unions.length || upazilas.length) {
      const under = upazilas.length
        ? await tx.location.findMany({
            where: { parentId: { in: upazilas } },
            select: { id: true, parentId: true },
          })
        : [];
      const parent = new Map(under.map((u) => [u.id, u.parentId!]));
      for (const g of await tx.application.groupBy({
        by: ['unionId'],
        where: { AND: [where, { unionId: { in: [...unions, ...parent.keys()] } }] },
        _count: { _all: true },
      })) {
        if (unions.includes(g.unionId)) add(g.unionId, g._count._all);
        const upazila = parent.get(g.unionId);
        if (upazila) add(upazila, g._count._all);
      }
    }
    return counts;
  }

  /** The table per area: target, applications, approved, complete and volunteers of each place. */
  async areas(viewer: ProjectViewer, projectId: string, query: DashboardTableQuery) {
    return boundedRead(this.prisma, async (tx) => {
      const reach = await this.reach(tx, viewer, projectId);
      const place = narrowestArea(query);
      const listed = await this.places(tx, reach, place);
      const rows = listed.slice((query.page - 1) * query.limit, query.page * query.limit);
      const ids = rows.map((r) => r.id);
      const where: Applications = place
        ? { AND: [reach.applications, applicationsAt(place)] }
        : reach.applications;
      const sessionAreas = new Set(
        (
          await tx.projectArea.findMany({
            where: { projectId, locationId: { in: ids } },
            select: { locationId: true },
          })
        ).map((a) => a.locationId),
      );
      const applications = await this.perPlace(tx, where, rows, sessionAreas);
      const approved = await this.perPlace(tx, { AND: [where, APPROVED] }, rows, sessionAreas);
      const completed = await this.perPlace(tx, { AND: [where, COMPLETED] }, rows, sessionAreas);
      const quotas = await tx.projectQuota.findMany({
        where: { projectId, locationId: { in: ids } },
        select: { locationId: true, target: true },
      });
      const target = new Map(quotas.map((q) => [q.locationId, q.target]));
      const placed = rows.map((row) => ({
        row,
        place: { level: row.level as AreaLevel, id: row.id } satisfies Place,
      }));
      // the volunteers of the page's places in one read, counted per place here
      const assigned = placed.length
        ? await tx.projectVolunteer.findMany({
            where: {
              AND: [reach.assignments, { OR: placed.map((p) => assignmentsAt(p.place)) }],
            },
            select: ASSIGNED_PLACES,
          })
        : [];
      return {
        rows: placed.map(({ row, place }) => ({
          locationId: row.id,
          level: place.level,
          name: label(row),
          target: target.get(row.id) ?? null,
          applications: applications.get(row.id) ?? 0,
          approved: approved.get(row.id) ?? 0,
          distributed: completed.get(row.id) ?? 0,
          volunteers: assigned.filter((a) => worksAt(place, a)).length,
        })),
        total: listed.length,
      };
    });
  }

  /**
   * The volunteers at work on the session inside the reach, by name: what each brought, had
   * approved and completed, and when they last worked on it. A name and counts only.
   */
  async volunteers(viewer: ProjectViewer, projectId: string, query: DashboardTableQuery) {
    return boundedRead(this.prisma, async (tx) => {
      const reach = await this.reach(tx, viewer, projectId);
      const place = narrowestArea(query);
      const where: Assignments = place
        ? { AND: [reach.assignments, assignmentsAt(place)] }
        : reach.assignments;
      const found = await tx.projectVolunteer.findMany({
        where,
        orderBy: [{ volunteer: { user: { displayName: 'asc' } } }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: {
          volunteerId: true,
          regionLocation: { select: LOCATION },
          volunteer: { select: { userId: true, user: { select: { displayName: true } } } },
        },
      });
      const ids = found.map((r) => r.volunteerId);
      /** The applications the table counts: the reader's reach, narrowed by the filter. */
      const counted: Applications = place
        ? { AND: [reach.applications, applicationsAt(place)] }
        : reach.applications;
      const brought: Applications = { AND: [counted, { ownerVolunteerId: { in: ids } }] };
      const perVolunteer = async (of: Applications) =>
        new Map(
          (
            await tx.application.groupBy({
              by: ['ownerVolunteerId'],
              where: of,
              _count: { _all: true },
              _max: { createdAt: true },
            })
          ).map((g) => [g.ownerVolunteerId, g]),
        );
      const applications = await perVolunteer(brought);
      const approved = await perVolunteer({ AND: [brought, APPROVED] });
      const completed = await perVolunteer({ AND: [brought, COMPLETED] });
      // work on an application counts only where the application does; work recorded on no
      // application (the distribution of a gathering) belongs to the volunteer alone
      const rows = await tx.activity.groupBy({
        by: ['doneBy'],
        where: {
          projectId,
          doneBy: { in: found.map((r) => r.volunteer.userId) },
          OR: [{ applicationId: null }, { application: counted }],
        },
        _max: { doneAt: true },
      });
      const recorded = new Map(rows.map((r) => [r.doneBy, r._max.doneAt]));
      return {
        rows: found.map((r) => {
          const last = [
            applications.get(r.volunteerId)?._max.createdAt,
            recorded.get(r.volunteer.userId),
          ].reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null);
          return {
            volunteerId: r.volunteerId,
            name: r.volunteer.user.displayName,
            region: { id: r.regionLocation.id, name: label(r.regionLocation) },
            applications: applications.get(r.volunteerId)?._count._all ?? 0,
            approved: approved.get(r.volunteerId)?._count._all ?? 0,
            distributed: completed.get(r.volunteerId)?._count._all ?? 0,
            lastWorkAt: last ? last.toISOString() : null,
          };
        }),
        total: await tx.projectVolunteer.count({ where }),
      };
    });
  }
}
