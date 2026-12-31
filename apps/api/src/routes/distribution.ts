import {
  courierAddressSchema,
  DISTRIBUTION_OUTCOMES,
  type DispatchCreate,
  dispatchCreateSchema,
  type DistributionDaysQuery,
  distributionDaysQuerySchema,
  type DistributionRowBody,
  distributionRowBodySchema,
  type Receipt,
  type Remainder,
  remainderSchema,
  REPORTED_STATUSES,
  receiptShape,
  STATUS_REPORT_DECISIONS,
  type StatusReportBody,
  statusReportBodySchema,
  type StatusReportDecision,
} from '@css/shared/distribution';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { pageQuery, type PageQuery } from '../core/pagination.js';
import { numberedPage, ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import type { VolunteerStock } from '../services/stock-account.js';

const uuid = z.uuid();
const date = z.iso.date();
export const dispatchView = z.object({
  id: uuid,
  projectId: uuid,
  volunteerId: uuid,
  volunteerName: z.string(),
  quantity: z.number().int(),
  dispatchedOn: date,
  courierAddress: courierAddressSchema,
  note: z.string().nullable(),
  recordedAt: z.string(),
  receipt: z
    .object({
      receivedQuantity: z.number().int(),
      receivedOn: date,
      plannedOn: date,
      shortfallReason: z.string().nullable(),
      receivedAt: z.string(),
    })
    .nullable(),
});
const listQuery = pageQuery.omit({ sort: true, include: true });
const rowView = z.object({
  id: uuid,
  applicationId: uuid,
  outcome: z.enum(DISTRIBUTION_OUTCOMES),
  on: date,
  laterDate: date.nullable(),
  items: z.array(z.object({ code: z.string(), received: z.boolean() })).nullable(),
  reportedStatus: z.enum(REPORTED_STATUSES).nullable(),
  reportState: z.enum(['pending', 'confirmed', 'declined', 'reverted']).nullable(),
  photoCount: z.int(),
  units: z.int().nullable(),
  groupActivityId: uuid.nullable(),
  application: z.object({
    status: z.string(),
    stage: z.string().nullable(),
    outcome: z.string().nullable(),
  }),
});

/** A row that gave an application what it got, as the office's day list reads it. */
const dayRowView = z.object({
  id: uuid,
  on: date,
  outcome: z.enum(DISTRIBUTION_OUTCOMES),
  units: z.int().nullable(),
  application: z.object({
    id: uuid,
    appNo: z.string().nullable(),
    kindCode: z.string().nullable(),
    name: z.string().nullable(),
    village: z.string().nullable(),
  }),
  volunteer: z.object({ id: uuid, name: z.string() }).nullable(),
});

const cells = {
  sent: z.int(),
  received: z.int(),
  distributed: z.int(),
  remaining: z.int(),
  damaged: z.int(),
  shortage: z.int(),
  difference: z.int(),
  balanced: z.boolean(),
};
const volunteerStockView = z.object({
  volunteerId: uuid,
  volunteerName: z.string(),
  ...cells,
  remainder: z
    .object({
      quantity: z.int(),
      note: z.string().nullable(),
      reportedAt: z.string(),
      verifiedAt: z.string().nullable(),
      verifiedByName: z.string().nullable(),
      version: z.string(),
    })
    .nullable(),
});
const projectStockView = z.object({
  total: z.object(cells),
  volunteers: z.array(volunteerStockView),
});

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

/** One account, with the version of its remaining figure also as the ETag once there is one. */
function withRemainderEtag(
  res: { setHeader: (k: string, v: string) => void },
  stock: VolunteerStock,
) {
  if (!stock.remainder) return ok(stock);
  const etag = stock.remainder.version;
  res.setHeader('ETag', etag);
  return ok(stock, { etag });
}

/**
 * The packages of a distribution project (openapi tag activities): the office sends packages to
 * a volunteer and lists what went to the volunteers of its area; the volunteer reads the own
 * dispatches and confirms each one received; both read the stock account, the volunteer writes
 * the remaining figure and the office verifies it.
 */
export function distributionRouter(
  deps: RouteDeps,
  c: Pick<
    Container,
    | 'dispatches'
    | 'distributionRows'
    | 'distributionDays'
    | 'statusReports'
    | 'stockAccount'
    | 'idempotency'
  >,
): Router {
  const router = Router();
  const op = { tag: 'activities', rateLimit: 'default' as const };

  defineRoute<DispatchCreate, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/dispatches',
    status: 201,
    operationId: 'activities.dispatch.create',
    summary: 'Send packages to a volunteer working on the project in the caller area',
    permission: 'stock.dispatch',
    scope: 'project',
    audit: 'stock.dispatched',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: dispatchCreateSchema,
    responses: {
      200: dispatchView,
      201: dispatchView,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const made = await c.dispatches.create(
        viewerOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      // a repeat of the request answers the dispatch it made the first time
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.dispatch);
    },
  });

  defineRoute<unknown, PageQuery & { volunteerId?: string }, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/dispatches',
    operationId: 'activities.dispatch.list',
    summary: 'The dispatches of the project to the volunteers of the caller areas, newest first',
    permission: 'stock.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: listQuery.extend({ volunteerId: uuid.optional() }),
    responses: { 200: z.array(dispatchView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.dispatches.list(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/me/projects/:projectId/dispatches',
    operationId: 'activities.dispatch.own',
    summary: 'The caller own dispatches on a project they work on, newest first',
    permission: 'stock.receive',
    scope: 'self',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    responses: { 200: z.array(dispatchView), 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.dispatches.own(principalOf(req), params.projectId)),
  });

  defineRoute<Receipt, unknown, { dispatchId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/dispatches/:dispatchId/receive',
    status: 200,
    operationId: 'activities.dispatch.receive',
    summary:
      'Confirm one own dispatch with the number received and the planned distribution day, once',
    permission: 'stock.receive',
    scope: 'self',
    audit: 'stock.received',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { dispatchId: uuid },
    body: receiptShape,
    responses: { 200: dispatchView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req, res }) => {
      const made = await c.dispatches.receive(
        principalOf(req),
        params.dispatchId,
        req.get('idempotency-key'),
        body,
      );
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.dispatch);
    },
  });

  defineRoute<DistributionRowBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/applications/:applicationId/distribution',
    operationId: 'activities.distribution.record',
    summary:
      "Record the day's distribution outcome of one application, for the volunteer's own application or for a volunteer of the caller area (clientUuid is the idempotency key)",
    permission: 'distribution.update',
    scope: 'application',
    audit: 'stage.distributed',
    idempotency: 'clientUuid',
    params: { applicationId: uuid },
    body: distributionRowBodySchema,
    responses: { 200: rowView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req, res }) => {
      const made = await c.distributionRows.record(viewerOf(req), params.applicationId, body);
      // the same row again answers what the first one wrote
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.row);
    },
  });

  defineRoute<StatusReportBody, unknown, { applicationId: string; decision: StatusReportDecision }>(
    router,
    deps,
    {
      ...op,
      method: 'post',
      path: '/applications/:applicationId/distribution/status-report/:decision',
      status: 200,
      operationId: 'activities.distribution.statusReport',
      summary:
        'Confirm, turn down or set back the death or relocation a volunteer reported, with reason',
      permission: 'beneficiary.status.confirm',
      scope: 'application',
      audit: 'beneficiary.status_confirmed',
      idempotency: 'none',
      params: { applicationId: uuid, decision: z.enum(STATUS_REPORT_DECISIONS) },
      body: statusReportBodySchema,
      responses: { 200: rowView, 401: null, 403: null, 404: null, 409: null, 422: null },
      handler: async ({ body, params, req }) =>
        ok(
          await c.statusReports.decide(
            viewerOf(req),
            params.applicationId,
            params.decision,
            body.reason,
          ),
        ),
    },
  );

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/stock',
    operationId: 'activities.stock.project',
    summary:
      'The stock account of each volunteer of the project in the caller areas, and their sum',
    permission: 'stock.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    // a read the database cannot answer in time answers 503 server.busy
    responses: { 200: projectStockView, 401: null, 403: null, 404: null, 503: null },
    handler: async ({ params, req }) =>
      ok(await c.stockAccount.ofProject(viewerOf(req), params.projectId)),
  });

  defineRoute<unknown, DistributionDaysQuery, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/distribution-days',
    operationId: 'activities.distribution.days',
    summary:
      "Which applications of a session were given what on which day, from whom and how many, in the caller's areas; by page number",
    permission: 'stock.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'list',
    params: { projectId: uuid },
    query: distributionDaysQuerySchema,
    // a read the database cannot answer in time answers 503 server.busy
    responses: {
      200: z.array(dayRowView),
      401: null,
      403: null,
      404: null,
      422: null,
      429: null,
      503: null,
    },
    handler: async ({ params, query, req }) =>
      numberedPage(
        await c.distributionDays.list(viewerOf(req), params.projectId, query),
        query.limit,
      ),
  });

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/me/projects/:projectId/stock',
    operationId: 'activities.stock.own',
    summary: 'The caller own stock account on a project they work on (ETag: the remaining figure)',
    permission: 'stock.receive',
    scope: 'self',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    responses: { 200: volunteerStockView, 401: null, 403: null, 404: null },
    handler: async ({ params, req, res }) =>
      withRemainderEtag(res, await c.stockAccount.own(principalOf(req), params.projectId)),
  });

  defineRoute<Remainder, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/me/projects/:projectId/remaining',
    operationId: 'activities.stock.remaining',
    summary:
      'Write or change the caller own remaining figure and what was done with it, until it is verified (If-Match on a change)',
    permission: 'stock.reconcile',
    scope: 'self',
    audit: 'stock.remainder_reported',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: false }],
    params: { projectId: uuid },
    body: remainderSchema,
    responses: {
      200: volunteerStockView,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) =>
      withRemainderEtag(
        res,
        await c.stockAccount.report(principalOf(req), params.projectId, req.get('if-match'), body),
      ),
  });

  defineRoute<unknown, unknown, { projectId: string; volunteerId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/stock/:volunteerId/verify',
    status: 200,
    operationId: 'activities.stock.verify',
    summary:
      "Verify a volunteer's remaining figure on the project, as read (If-Match), which settles it",
    permission: 'stock.reconcile',
    scope: 'project',
    audit: 'stock.remainder_verified',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { projectId: uuid, volunteerId: uuid },
    body: z.strictObject({}),
    responses: { 200: volunteerStockView, 401: null, 403: null, 404: null, 409: null, 412: null },
    handler: async ({ params, req, res }) =>
      withRemainderEtag(
        res,
        await c.stockAccount.verify(
          viewerOf(req),
          params.projectId,
          params.volunteerId,
          req.get('if-match'),
        ),
      ),
  });

  return router;
}
