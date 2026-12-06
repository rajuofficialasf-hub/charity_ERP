import {
  AREA_LEVELS,
  type DashboardFilter,
  dashboardFilterSchema,
  type DashboardTableQuery,
  dashboardTableQuerySchema,
  FUNNEL_STATES,
  PROJECT_STATUSES,
} from '@css/shared/projects';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';

const uuid = z.uuid();
const count = z.number().int();
const label = z.object({ bn: z.string(), en: z.string() });

/** The work figures of a session inside the reader's reach: counts only. */
const dashboardView = z.object({
  projectId: uuid,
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

/** One place of the area table. */
const areaRow = z.object({
  locationId: uuid,
  level: z.enum(AREA_LEVELS),
  name: label,
  target: count.nullable(),
  applications: count,
  approved: count,
  distributed: count,
  volunteers: count,
});

/** One volunteer of the volunteer table: a name and counts, nothing of the official section. */
const volunteerRow = z.object({
  volunteerId: uuid,
  name: z.string(),
  region: z.object({ id: uuid, name: label }),
  applications: count,
  approved: count,
  distributed: count,
  lastWorkAt: z.string().nullable(),
});

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });
const table = <T>(result: { rows: T[]; total: number }, limit: number) =>
  page(result.rows, { limit, total: result.total, nextCursor: null, prevCursor: null });

/**
 * The project dashboard (openapi tag projects): the work figures of one session, its table per
 * area and its table of volunteers, each inside what the reader reaches of the session.
 */
export function projectDashboardRouter(
  deps: RouteDeps,
  c: Pick<Container, 'projectDashboard'>,
): Router {
  const router = Router();
  const op = {
    tag: 'projects',
    method: 'get' as const,
    permission: 'dashboard.project.view',
    scope: 'project' as const,
    audit: 'none' as const,
    idempotency: 'none' as const,
    rateLimit: 'list' as const,
    params: { projectId: uuid },
  };
  const errors = { 401: null, 403: null, 404: null, 422: null, 429: null, 503: null } as const;

  defineRoute<unknown, DashboardFilter, { projectId: string }>(router, deps, {
    ...op,
    path: '/projects/:projectId/dashboard',
    operationId: 'projects.dashboard.figures',
    summary:
      "A session's work figures inside the caller's reach: applications by state, distribution, volunteers",
    query: dashboardFilterSchema,
    responses: { 200: dashboardView, ...errors },
    handler: async ({ params, query, req }) =>
      ok(await c.projectDashboard.figures(viewerOf(req), params.projectId, query)),
  });

  defineRoute<unknown, DashboardTableQuery, { projectId: string }>(router, deps, {
    ...op,
    path: '/projects/:projectId/dashboard/areas',
    operationId: 'projects.dashboard.areas',
    summary:
      "A session's figures per area of the caller's reach, or per place one level under the filter; by page number",
    query: dashboardTableQuerySchema,
    responses: { 200: z.array(areaRow), ...errors },
    handler: async ({ params, query, req }) =>
      table(await c.projectDashboard.areas(viewerOf(req), params.projectId, query), query.limit),
  });

  defineRoute<unknown, DashboardTableQuery, { projectId: string }>(router, deps, {
    ...op,
    path: '/projects/:projectId/dashboard/volunteers',
    operationId: 'projects.dashboard.volunteers',
    summary:
      "The volunteers at work on a session inside the caller's reach with their counts, by name; by page number",
    query: dashboardTableQuerySchema,
    responses: { 200: z.array(volunteerRow), ...errors },
    handler: async ({ params, query, req }) =>
      table(
        await c.projectDashboard.volunteers(viewerOf(req), params.projectId, query),
        query.limit,
      ),
  });

  return router;
}
