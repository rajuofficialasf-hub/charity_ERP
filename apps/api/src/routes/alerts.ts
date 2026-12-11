import {
  ALERT_KINDS,
  ALERT_SEVERITIES,
  ALERT_STATUSES,
  type AlertCloseBody,
  alertCloseSchema,
  type AlertsQuery,
  alertsQuerySchema,
  type SessionAlertsQuery,
  sessionAlertsQuerySchema,
} from '@css/shared/projects';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { numberedPage, ok } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';

const uuid = z.uuid();
const label = z.object({ bn: z.string(), en: z.string() });
const figure = z.number().optional();

/** An alert as its readers meet it: counts and names, never an identity number. */
const alertView = z.object({
  id: uuid,
  kind: z.enum(ALERT_KINDS),
  severity: z.enum(ALERT_SEVERITIES),
  status: z.enum(ALERT_STATUSES),
  project: z.object({ id: uuid, code: z.string(), year: z.number().int(), name: label }),
  area: z.object({ id: uuid, level: z.string(), name: label }).nullable(),
  volunteer: z.object({ id: uuid, name: z.string() }).nullable(),
  figures: z.object({ count: figure, days: figure, difference: figure, percent: figure }),
  people: z
    .array(z.object({ beneficiaryId: uuid, benNo: z.string(), name: z.string() }))
    .nullable(),
  photos: z.object({ activityId: uuid, in: z.boolean(), mayAdd: z.boolean() }).nullable(),
  raisedAt: z.string(),
  updatedAt: z.string(),
  resolvedAt: z.string().nullable(),
  resolvedBy: z.object({ id: uuid, name: z.string() }).nullable(),
  resolutionNote: z.string().nullable(),
  byHand: z.boolean(),
  mayClose: z.boolean(),
  version: z.string(),
});

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

/**
 * The monitoring alerts (openapi tag projects): the alerts of one session, the alerts across the
 * sessions a reader reaches, and the close by hand of an alert about something that happened.
 */
export function alertsRouter(deps: RouteDeps, c: Pick<Container, 'alertList'>): Router {
  const router = Router();
  const read = {
    tag: 'projects',
    method: 'get' as const,
    permission: 'monitoring.view',
    scope: 'project' as const,
    audit: 'none' as const,
    idempotency: 'none' as const,
    rateLimit: 'list' as const,
  };
  // a list read the database cannot answer in time answers 503 server.busy
  const errors = { 401: null, 403: null, 422: null, 429: null, 503: null } as const;

  defineRoute<unknown, SessionAlertsQuery, { projectId: string }>(router, deps, {
    ...read,
    path: '/projects/:projectId/alerts',
    operationId: 'projects.alerts.session',
    summary:
      "A session's alerts inside the caller's reach, open or closed; the budget's only with the budget; by page number",
    params: { projectId: uuid },
    query: sessionAlertsQuerySchema,
    responses: { 200: z.array(alertView), ...errors, 404: null },
    handler: async ({ params, query, req }) =>
      numberedPage(await c.alertList.list(viewerOf(req), query, params.projectId), query.limit),
  });

  defineRoute<unknown, AlertsQuery>(router, deps, {
    ...read,
    path: '/alerts',
    operationId: 'projects.alerts.list',
    summary:
      "The alerts of every session inside the caller's reach, open or closed, by kind and session; by page number",
    query: alertsQuerySchema,
    responses: { 200: z.array(alertView), ...errors },
    handler: async ({ query, req }) =>
      numberedPage(await c.alertList.list(viewerOf(req), query), query.limit),
  });

  defineRoute<AlertCloseBody, unknown, { alertId: string }>(router, deps, {
    tag: 'projects',
    method: 'post',
    path: '/alerts/:alertId/close',
    status: 200,
    operationId: 'projects.alerts.close',
    summary:
      'Close an alert about something that happened, with a comment; an alert whose cause ends by itself is left to the system',
    permission: 'monitoring.alert.close',
    scope: 'project',
    audit: 'alert.closed',
    idempotency: 'none',
    rateLimit: 'default',
    params: { alertId: uuid },
    headers: [{ name: 'If-Match', required: true }],
    body: alertCloseSchema,
    responses: { 200: alertView, 401: null, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.alertList.close(viewerOf(req), params.alertId, req.get('if-match'), body.comment)),
  });

  return router;
}
