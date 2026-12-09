import {
  PROBLEM_REPORT_STATUSES,
  type ProblemReportCreateBody,
  problemReportCreateSchema,
  type ProblemReportsQuery,
  problemReportsQuerySchema,
  type ProblemReportStatusBody,
  problemReportStatusSchema,
} from '@css/shared/problem-reports';
import { Router } from 'express';
import { z } from 'zod';
import { principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { reportPhotoBody } from '../files/photo-body.js';
import { numberedPage, ok } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';

const uuid = z.uuid();
const person = z.object({ id: uuid, name: z.string() });

/** A report as its reporter and its readers meet it. */
const reportView = z.object({
  id: uuid,
  status: z.enum(PROBLEM_REPORT_STATUSES),
  description: z.string(),
  pagePath: z.string().nullable(),
  appVersion: z.string().nullable(),
  userAgent: z.string().nullable(),
  language: z.string(),
  reporter: person.extend({ kind: z.string(), roles: z.array(z.string()) }),
  photo: z.object({ fileId: uuid }).nullable(),
  resolution: z.object({ comment: z.string(), by: person, at: z.string() }).nullable(),
  mayManage: z.boolean(),
  version: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/**
 * The problem reports of the pilot (openapi tag problem-reports): a person sends a report and its
 * one photo and reads their own; the central team and the RPMs read the reports inside their
 * reach and move them. A report outside the caller's reach answers 404.
 */
export function problemReportsRouter(
  deps: RouteDeps,
  c: Pick<Container, 'problemReports' | 'idempotency'>,
): Router {
  const router = Router();
  // a volunteer whose registration still waits is signed in and may meet a problem too
  const own = {
    tag: 'problem-reports',
    permission: 'problem_report.create',
    scope: 'self' as const,
    allowPending: true,
  };

  defineRoute<ProblemReportCreateBody>(router, deps, {
    ...own,
    method: 'post',
    path: '/problem-reports',
    status: 201,
    operationId: 'problemReports.create',
    summary:
      'Send a problem report from the app: the description, the page without its query, the app version and the language; the phone is read from the request',
    audit: 'problem_report.created',
    idempotency: 'none',
    rateLimit: 'problem-report',
    body: problemReportCreateSchema,
    responses: { 201: reportView, 401: null, 403: null, 422: null, 429: null },
    handler: async ({ body, req }) =>
      ok(await c.problemReports.create(principalOf(req), body, req.get('user-agent'))),
  });

  defineRoute<unknown, unknown, { reportId: string }>(router, deps, {
    ...own,
    method: 'put',
    path: '/problem-reports/:reportId/photo',
    status: 201,
    operationId: 'problemReports.photo',
    summary:
      "The one photo of the caller's own report while it is new, a JPEG or PNG up to 5 MB; the same photo again answers its file with Idempotent-Replay",
    audit: 'file.uploaded',
    idempotency: 'none',
    rateLimit: 'upload',
    params: { reportId: uuid },
    before: [reportPhotoBody],
    responses: {
      200: z.object({ fileId: uuid }),
      201: z.object({ fileId: uuid }),
      401: null,
      403: null,
      404: null,
      409: null,
      413: null,
      415: null,
      429: null,
    },
    handler: async ({ params, req, res }) => {
      const result = await c.problemReports.attachPhoto(
        principalOf(req),
        params.reportId,
        req.body,
      );
      if (result.replay) c.idempotency.markReplay(res);
      return ok(result.value);
    },
  });

  defineRoute<unknown, ProblemReportsQuery>(router, deps, {
    ...own,
    method: 'get',
    path: '/me/problem-reports',
    operationId: 'problemReports.own',
    summary:
      "The caller's own reports, newest first, with the comment of a resolved one; by page number",
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'list',
    query: problemReportsQuerySchema,
    responses: { 200: z.array(reportView), 401: null, 403: null, 422: null, 429: null },
    handler: async ({ query, req }) =>
      numberedPage(await c.problemReports.own(principalOf(req), query), query.limit),
  });

  defineRoute<unknown, ProblemReportsQuery>(router, deps, {
    tag: 'problem-reports',
    method: 'get',
    path: '/problem-reports',
    operationId: 'problemReports.list',
    summary:
      "The reports inside the caller's reach, newest first, by status; an RPM's are those of the volunteers they reach; by page number",
    permission: 'problem_report.view',
    scope: 'volunteer',
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'list',
    query: problemReportsQuerySchema,
    // a list the database cannot answer in time answers 503 server.busy
    responses: { 200: z.array(reportView), 401: null, 403: null, 422: null, 429: null, 503: null },
    handler: async ({ query, req }) =>
      numberedPage(
        await c.problemReports.list({ principal: principalOf(req), scope: scopeOf(req) }, query),
        query.limit,
      ),
  });

  defineRoute<unknown, unknown, { reportId: string }>(router, deps, {
    ...own,
    method: 'get',
    path: '/problem-reports/:reportId',
    operationId: 'problemReports.get',
    summary:
      "One report: the caller's own, or one inside the reach of their reading permission; any other answers 404",
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'default',
    params: { reportId: uuid },
    responses: { 200: reportView, 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.problemReports.read(principalOf(req), params.reportId)),
  });

  defineRoute<ProblemReportStatusBody, unknown, { reportId: string }>(router, deps, {
    tag: 'problem-reports',
    method: 'post',
    path: '/problem-reports/:reportId/status',
    status: 200,
    operationId: 'problemReports.move',
    summary:
      'Take a report up, or resolve it with a comment: new to in progress or resolved, in progress to resolved',
    permission: 'problem_report.manage',
    scope: 'volunteer',
    audit: 'problem_report.status_changed',
    idempotency: 'none',
    rateLimit: 'default',
    params: { reportId: uuid },
    headers: [{ name: 'If-Match', required: true }],
    body: problemReportStatusSchema,
    responses: {
      200: reportView,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req }) =>
      ok(
        await c.problemReports.move(
          { principal: principalOf(req), scope: scopeOf(req) },
          params.reportId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  return router;
}
