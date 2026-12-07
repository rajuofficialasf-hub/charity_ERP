import { DASHBOARD_TABLE_LIMIT } from '@css/shared/projects';
import { api } from '../../../api/client';
import type {
  DashboardArea,
  DashboardAreaPage,
  DashboardFigures,
  DashboardVolunteer,
  DashboardVolunteerPage,
} from '../../../api/schemas';
import type { AreaFilterValues } from '../../AreaFilter';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { DashboardArea, DashboardFigures, DashboardVolunteer };

/** The rows a table of the dashboard shows on a page. */
export const DASHBOARD_PAGE_SIZE = DASHBOARD_TABLE_LIMIT;

/** How long a read of the dashboard stays fresh: its figures move slowly, a minute is enough. */
export const DASHBOARD_STALE_MS = 60_000;

/**
 * The dashboard's reads live under the projects' key, so every write that refreshes a session (a
 * move of its lifecycle, a transfer) refreshes its figures too.
 */
export const dashboardKey = (projectId: string) => [...PROJECTS_KEY, 'dashboard', projectId];

const table = (area: AreaFilterValues, page: number) => ({
  ...area,
  page: String(page),
  limit: String(DASHBOARD_PAGE_SIZE),
});

/** GET /projects/{projectId}/dashboard: the work figures inside the caller's reach and the area. */
export const dashboardFigures = (projectId: string, area: AreaFilterValues) =>
  api<DashboardFigures>(`/projects/${projectId}/dashboard${listQuery(area)}`);

/** GET /projects/{projectId}/dashboard/areas: the figures per place, a page by its number. */
export const dashboardAreas = (projectId: string, area: AreaFilterValues, page: number) =>
  api<DashboardAreaPage>(`/projects/${projectId}/dashboard/areas${listQuery(table(area, page))}`, {
    envelope: true,
  });

/** GET /projects/{projectId}/dashboard/volunteers: the volunteers at work, a page by its number. */
export const dashboardVolunteers = (projectId: string, area: AreaFilterValues, page: number) =>
  api<DashboardVolunteerPage>(
    `/projects/${projectId}/dashboard/volunteers${listQuery(table(area, page))}`,
    { envelope: true },
  );
