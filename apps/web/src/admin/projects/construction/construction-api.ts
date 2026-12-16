import type { HouseWorkersBody } from '@css/shared/construction';
import { api } from '../../../api/client';
import type {
  BulkReview,
  House,
  HousePage,
  HouseSummary,
  HouseWorkerCandidates,
} from '../../../api/schemas';
import { PAGE_SIZE, pageParams } from '../../list-paging';
import { listQuery } from '../../list-query';
import { PROJECTS_KEY } from '../projects-api';

export type { House };

/** The filters the tab keeps in the address. */
export const HOUSE_FILTER_KEYS = [
  'stage',
  'missing',
  'paidVolunteerUserId',
  'divisionId',
  'districtId',
  'upazilaId',
  'unionId',
] as const;
export type HouseFilterKey = (typeof HOUSE_FILTER_KEYS)[number];
export type HouseFilterValues = Partial<Record<HouseFilterKey, string>>;

export const housesKey = (projectId: string) =>
  [...PROJECTS_KEY, 'construction', projectId] as const;

/** A page of the project's approved houses; the division and the upazila only narrow the picker. */
export function housePage(
  projectId: string,
  filters: HouseFilterValues,
  q: string,
  page: number,
  cursor: string | null,
) {
  const { divisionId: _division, upazilaId: _upazila, ...sent } = filters;
  return api<HousePage>(
    `/projects/${projectId}/houses${listQuery({
      ...sent,
      q: q || undefined,
      ...pageParams(page, cursor),
      limit: String(PAGE_SIZE),
      include: 'total',
    })}`,
    { envelope: true },
  );
}

/** How many of the houses stand at each stage, and who holds them. */
export const houseSummary = (projectId: string) =>
  api<HouseSummary>(`/projects/${projectId}/houses/summary`);

/** The people who may be given to these houses. */
export const houseWorkerCandidates = (projectId: string, houseIds: string[]) =>
  api<HouseWorkerCandidates>(
    `/projects/${projectId}/house-worker-candidates?${houseIds
      .map((id) => `houseId=${encodeURIComponent(id)}`)
      .join('&')}`,
  );

/** Gives houses their people, each house on its own; the key makes a second press answer the first. */
export const assignHouseWorkers = (projectId: string, key: string, body: HouseWorkersBody) =>
  api<BulkReview>(`/projects/${projectId}/house-workers`, {
    method: 'PUT',
    body,
    headers: { 'Idempotency-Key': key },
  });
