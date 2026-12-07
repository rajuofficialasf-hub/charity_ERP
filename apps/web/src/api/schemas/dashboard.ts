import { AREA_LEVELS, FUNNEL_STATES, PROJECT_STATUSES } from '@css/shared/projects';
import { z } from 'zod';
import { bilingual, dateTime } from './common';

const count = z.number().int();

/**
 * The work figures of a session inside the reader's reach (`GET /projects/{id}/dashboard`): the
 * applications by state, the distribution figures of a session that distributes, the volunteers
 * and teams. `reach` says whether they are the whole session's or the reader's areas of it.
 */
export const dashboardFiguresSchema = z.object({
  projectId: z.uuid(),
  status: z.enum(PROJECT_STATUSES),
  reach: z.enum(['whole', 'area']),
  applications: count,
  approved: count,
  funnel: z.array(z.object({ state: z.enum(FUNNEL_STATES), count })),
  waitlisted: count,
  rejected: count,
  distribution: z
    .object({
      distributed: count,
      photosMissing: count,
      absentOrLater: count,
      notDistributed: count,
    })
    .nullable(),
  volunteers: z.object({ active: count, teams: count }),
});
export type DashboardFigures = z.infer<typeof dashboardFiguresSchema>;

/** A page of a dashboard table, read with its envelope for the number of rows in all. */
const tableOf = <T extends z.ZodType>(row: T) =>
  z.object({ data: z.array(row), meta: z.object({ total: count }) });

/** One place of the area table (`GET /projects/{id}/dashboard/areas`). */
export const dashboardAreaSchema = z.object({
  locationId: z.uuid(),
  level: z.enum(AREA_LEVELS),
  name: bilingual,
  target: count.nullable(),
  applications: count,
  approved: count,
  distributed: count,
  volunteers: count,
});
export type DashboardArea = z.infer<typeof dashboardAreaSchema>;
export const dashboardAreaPageSchema = tableOf(dashboardAreaSchema);
export type DashboardAreaPage = z.infer<typeof dashboardAreaPageSchema>;

/** One volunteer of the volunteer table (`GET /projects/{id}/dashboard/volunteers`). */
export const dashboardVolunteerSchema = z.object({
  volunteerId: z.uuid(),
  name: z.string(),
  region: z.object({ id: z.uuid(), name: bilingual }),
  applications: count,
  approved: count,
  distributed: count,
  lastWorkAt: dateTime.nullable(),
});
export type DashboardVolunteer = z.infer<typeof dashboardVolunteerSchema>;
export const dashboardVolunteerPageSchema = tableOf(dashboardVolunteerSchema);
export type DashboardVolunteerPage = z.infer<typeof dashboardVolunteerPageSchema>;
