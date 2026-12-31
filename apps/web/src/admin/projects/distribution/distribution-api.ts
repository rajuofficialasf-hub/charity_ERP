import type { DispatchCreate, DistributionRowBody } from '@css/shared/distribution';
import { api } from '../../../api/client';
import type {
  Dispatch,
  DispatchPage,
  DistributionDay,
  DistributionDayPage,
  OfficeApplicationPage,
  ProjectStock,
  VolunteerStock,
} from '../../../api/schemas';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { Dispatch, DistributionDay, ProjectStock, VolunteerStock };

/** What a session sends its volunteers and counts in its stock: packages, or saplings. */
export type StockUnit = 'package' | 'sapling';

export const stockKey = (projectId: string) =>
  [...PROJECTS_KEY, 'distribution', projectId, 'stock'] as const;
export const dispatchesKey = (projectId: string) =>
  [...PROJECTS_KEY, 'distribution', projectId, 'dispatches'] as const;

/** The stock account of each volunteer in the caller's areas, and their sum. */
export const projectStock = (projectId: string) =>
  api<ProjectStock>(`/projects/${projectId}/stock`);

export const daysKey = (projectId: string) =>
  [...PROJECTS_KEY, 'distribution', projectId, 'days'] as const;

/** The rows of the day list a page holds. */
export const DAYS_PAGE = 50;

/** What was given out on which day in the caller's areas, newest first, by page number. */
export const distributionDays = (
  projectId: string,
  page: number,
  range: { from?: string; to?: string },
) =>
  api<DistributionDayPage>(
    `/projects/${projectId}/distribution-days${listQuery({
      page: String(page),
      limit: String(DAYS_PAGE),
      from: range.from || undefined,
      to: range.to || undefined,
    })}`,
    { envelope: true },
  );

/** The dispatches to the volunteers of the caller's areas, newest first, page by page. */
export const projectDispatches = (projectId: string, cursor: string | null) =>
  api<DispatchPage>(
    `/projects/${projectId}/dispatches${listQuery({ limit: '50', cursor: cursor ?? undefined })}`,
    { envelope: true },
  );

/** The newest dispatch to one volunteer on the project, or none. */
export const lastDispatchTo = async (projectId: string, volunteerId: string) =>
  (
    await api<DispatchPage>(
      `/projects/${projectId}/dispatches${listQuery({ limit: '1', volunteerId })}`,
      { envelope: true },
    )
  ).data[0] ?? null;

/** Sends packages to a volunteer; the key makes a second press answer the first one. */
export const createDispatch = (projectId: string, key: string, body: DispatchCreate) =>
  api<Dispatch>(`/projects/${projectId}/dispatches`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** Verifies a volunteer's remaining figure as it was read. */
export const verifyRemainder = (projectId: string, volunteerId: string, version: string) =>
  api<VolunteerStock>(`/projects/${projectId}/stock/${volunteerId}/verify`, {
    method: 'POST',
    body: {},
    headers: { 'If-Match': version },
  });

/** A volunteer's applications in implementation, the ones a row may be recorded for, every page. */
export async function implementationOf(projectId: string, volunteerId: string) {
  const all: OfficeApplicationPage['data'] = [];
  let cursor: string | null = null;
  do {
    const page: OfficeApplicationPage = await api<OfficeApplicationPage>(
      `/projects/${projectId}/applications${listQuery({
        status: 'implementation',
        ownerVolunteerId: volunteerId,
        limit: '100',
        cursor: cursor ?? undefined,
      })}`,
      { envelope: true },
    );
    all.push(...page.data);
    cursor = page.meta.nextCursor;
  } while (cursor);
  return all;
}

/** Records the day's outcome of one application for its volunteer; answers the row's id. */
export const recordRow = (applicationId: string, body: DistributionRowBody) =>
  api<{ id: string }>(`/applications/${applicationId}/distribution`, { method: 'PUT', body });
