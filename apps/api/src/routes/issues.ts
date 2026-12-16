import {
  type IssueAssignBody,
  type IssueAssigneesQuery,
  issueAssigneesQuerySchema,
  issueAssignSchema,
  type IssueCreateBody,
  issueCreateSchema,
  type IssueReopenBody,
  issueReopenSchema,
  type IssueResolveBody,
  issueResolveSchema,
  type IssuesQuery,
  issuesQuerySchema,
} from '@css/shared/issues';
import { Router } from 'express';
import { z } from 'zod';
import { principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { numberedPage, ok } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import {
  issueAssigneeSchema,
  issueDetailSchema,
  issueSchema,
  issueSummarySchema,
} from '../services/issues.js';

const uuid = z.uuid();
const onProject = { projectId: uuid };
const onIssue = { issueId: uuid };
type OnProject = { projectId: string };
type OnIssue = { issueId: string };

/**
 * The issue log of a project (openapi tag issues): everyone working on the project reads it, the
 * people on the site, the office and the Procurement Team raise an issue, the office gives it to
 * a person, the office or the Procurement Team writes the solution, and its raiser or the office
 * opens it again. An issue outside the caller's reach answers 404, a step that is not theirs 403.
 */
export function issuesRouter(
  deps: RouteDeps,
  c: Pick<Container, 'issues' | 'idempotency'>,
): Router {
  const router = Router();
  const read = {
    tag: 'issues',
    method: 'get' as const,
    permission: 'issue.view',
    scope: 'project' as const,
    audit: 'none' as const,
    idempotency: 'none' as const,
  };
  const step = {
    tag: 'issues',
    method: 'post' as const,
    status: 200,
    scope: 'project' as const,
    idempotency: 'none' as const,
    rateLimit: 'default' as const,
    params: onIssue,
    headers: [{ name: 'If-Match', required: true }],
    responses: {
      200: issueDetailSchema,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
  };

  defineRoute<unknown, IssuesQuery, OnProject>(router, deps, {
    ...read,
    path: '/projects/:projectId/issues',
    operationId: 'issues.list',
    summary:
      "The issues of a project inside the caller's reach, newest first, by state, type, the caller's own part and house; by page number",
    rateLimit: 'list',
    params: onProject,
    query: issuesQuerySchema,
    responses: {
      200: z.array(issueSchema),
      401: null,
      403: null,
      404: null,
      422: null,
      429: null,
      503: null,
    },
    handler: async ({ params, query, req }) =>
      numberedPage(
        await c.issues.list(principalOf(req), scopeOf(req), params.projectId, query),
        query.limit,
      ),
  });

  defineRoute<unknown, unknown, OnProject>(router, deps, {
    ...read,
    path: '/projects/:projectId/issues/summary',
    operationId: 'issues.summary',
    summary:
      'How many issues stand in each state, the types a new issue may carry and whether the caller may raise one',
    rateLimit: 'list',
    params: onProject,
    responses: {
      200: issueSummarySchema,
      401: null,
      403: null,
      404: null,
      429: null,
      503: null,
    },
    handler: async ({ params, req }) =>
      ok(await c.issues.summary(principalOf(req), scopeOf(req), params.projectId)),
  });

  defineRoute<IssueCreateBody, unknown, OnProject>(router, deps, {
    tag: 'issues',
    method: 'post',
    path: '/projects/:projectId/issues',
    status: 201,
    operationId: 'issues.raise',
    summary:
      'Raise an issue on a project, with or without a house; the same client id again answers the issue it made with Idempotent-Replay',
    permission: 'issue.raise',
    scope: 'project',
    audit: 'issue.raised',
    idempotency: 'clientUuid',
    rateLimit: 'default',
    params: onProject,
    body: issueCreateSchema,
    responses: {
      200: issueDetailSchema,
      201: issueDetailSchema,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ params, body, req, res }) => {
      const result = await c.issues.raise(principalOf(req), params.projectId, body);
      if (result.replay) c.idempotency.markReplay(res);
      return ok(result.value);
    },
  });

  defineRoute<unknown, unknown, OnIssue>(router, deps, {
    ...read,
    path: '/issues/:issueId',
    operationId: 'issues.get',
    summary: 'One issue with its photos, its solution and everything that happened to it',
    rateLimit: 'default',
    params: onIssue,
    responses: { 200: issueDetailSchema, 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.issues.read(principalOf(req), scopeOf(req), params.issueId)),
  });

  defineRoute<unknown, IssueAssigneesQuery, OnIssue>(router, deps, {
    ...read,
    path: '/issues/:issueId/assignees',
    operationId: 'issues.assignees',
    summary:
      'The people working on the project who may be given the issue, by name; up to 50, the officials first',
    permission: 'issue.assign',
    rateLimit: 'list',
    params: onIssue,
    query: issueAssigneesQuerySchema,
    responses: {
      200: z.array(issueAssigneeSchema),
      401: null,
      403: null,
      404: null,
      422: null,
      429: null,
    },
    handler: async ({ params, query, req }) =>
      ok(await c.issues.assignees(principalOf(req), scopeOf(req), params.issueId, query)),
  });

  defineRoute<IssueAssignBody, unknown, OnIssue>(router, deps, {
    ...step,
    path: '/issues/:issueId/assign',
    operationId: 'issues.assign',
    summary: 'Give an unresolved issue to a person working on the project; it is then in progress',
    permission: 'issue.assign',
    audit: 'issue.assigned',
    body: issueAssignSchema,
    handler: async ({ params, body, req }) =>
      ok(
        await c.issues.assign(
          principalOf(req),
          scopeOf(req),
          params.issueId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  defineRoute<IssueResolveBody, unknown, OnIssue>(router, deps, {
    ...step,
    path: '/issues/:issueId/resolve',
    operationId: 'issues.resolve',
    summary:
      'Write the solution of an issue; the Procurement Team only of one it raised, a paid volunteer raised or the office gave it',
    permission: 'issue.resolve',
    audit: 'issue.resolved',
    body: issueResolveSchema,
    handler: async ({ params, body, req }) =>
      ok(
        await c.issues.resolve(
          principalOf(req),
          scopeOf(req),
          params.issueId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  defineRoute<IssueReopenBody, unknown, OnIssue>(router, deps, {
    ...step,
    path: '/issues/:issueId/reopen',
    operationId: 'issues.reopen',
    summary:
      'Open a resolved issue again with a reason, by the person who raised it or by the office',
    permission: 'issue.view',
    audit: 'issue.reopened',
    body: issueReopenSchema,
    handler: async ({ params, body, req }) =>
      ok(await c.issues.reopen(principalOf(req), params.issueId, req.get('if-match'), body)),
  });

  return router;
}
