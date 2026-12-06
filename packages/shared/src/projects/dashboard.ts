import { z } from 'zod';

/**
 * The project dashboard (docs/BUSINESS_RULES.md, "the project dashboard"): what the API's
 * requests take and the names the API and the screens share.
 */
const uuid = z.uuid();

/**
 * The states of the funnel, in the order the work moves through them. A draft and a deleted
 * application are nobody's work and are left out; waitlisted and rejected stand beside the funnel.
 */
export const FUNNEL_STATES = [
  'needs_verification',
  'submitted',
  'under_review',
  'reviewed',
  'approved',
  'implementation',
  'completed',
  'closed',
] as const;
export type FunnelState = (typeof FUNNEL_STATES)[number];

/** The levels of the area filter, from the widest to the narrowest. */
export const AREA_LEVELS = ['division', 'district', 'upazila', 'union'] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];

/** The area filter of the dashboard: each narrows the figures inside what the reader reaches. */
export const dashboardFilterSchema = z.strictObject({
  divisionId: uuid.optional(),
  districtId: uuid.optional(),
  upazilaId: uuid.optional(),
  unionId: uuid.optional(),
});
export type DashboardFilter = z.infer<typeof dashboardFilterSchema>;

export const DASHBOARD_TABLE_LIMIT = 25;
export const DASHBOARD_TABLE_MAX_LIMIT = 100;
/** The last page a table answers; its lists are a session's areas and volunteers, never longer. */
export const DASHBOARD_TABLE_MAX_PAGE = 1000;

/** A table of the dashboard: the area filter and a page of rows by its number. */
export const dashboardTableQuerySchema = dashboardFilterSchema.extend({
  page: z.coerce.number().int().min(1).max(DASHBOARD_TABLE_MAX_PAGE).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(DASHBOARD_TABLE_MAX_LIMIT)
    .default(DASHBOARD_TABLE_LIMIT),
});
export type DashboardTableQuery = z.infer<typeof dashboardTableQuerySchema>;

/** The narrowest place the filter names: a union inside an upazila is the union. */
export function narrowestArea(filter: DashboardFilter): { level: AreaLevel; id: string } | null {
  if (filter.unionId) return { level: 'union', id: filter.unionId };
  if (filter.upazilaId) return { level: 'upazila', id: filter.upazilaId };
  if (filter.districtId) return { level: 'district', id: filter.districtId };
  if (filter.divisionId) return { level: 'division', id: filter.divisionId };
  return null;
}
