import {
  type ConstructionUpdateBody,
  constructionUpdateSchema,
  type HouseFilter,
  houseFilterSchema,
  type HouseWorkerCandidateQuery,
  houseWorkerCandidateQuery,
  type HouseWorkersBody,
  houseWorkersSchema,
  type StepBackBody,
  stepBackSchema,
  type SuccessionBody,
  successionSchema,
} from '@css/shared/construction';
import { Router } from 'express';
import { z } from 'zod';
import { bulkResponse } from '../applications/bulk.js';
import { houseProgressSchema } from '../applications/construction-progress.js';
import { houseWorkerCandidatesSchema } from '../applications/house-workers.js';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import {
  pageNumberQuery,
  type PageNumberQuery,
  pageQuery,
  type PageQuery,
} from '../core/pagination.js';
import { ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import { houseSchema, houseSummarySchema } from '../services/construction-list.js';

const uuid = z.uuid();
const housesQuery = pageQuery
  .omit({ sort: true })
  .extend(pageNumberQuery.shape)
  .extend(houseFilterSchema.shape);
const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

/** House construction (openapi tag construction): the approved houses, their people, their progress. */
export function constructionRouter(
  deps: RouteDeps,
  c: Pick<
    Container,
    | 'constructionList'
    | 'constructionProgress'
    | 'constructionCompletion'
    | 'constructionSuccession'
    | 'houseWorkers'
    | 'idempotency'
  >,
): Router {
  const router = Router();
  const op = { tag: 'construction', rateLimit: 'default' as const };

  defineRoute<unknown, HouseFilter & PageQuery & PageNumberQuery, { projectId: string }>(
    router,
    deps,
    {
      ...op,
      method: 'get',
      path: '/projects/:projectId/houses',
      operationId: 'construction.houses.list',
      summary:
        'The approved houses of a construction project within scope: each with its stage and its two people, by the stage, the missing person, the paid volunteer, the area or a search',
      permission: 'application.view',
      scope: 'application',
      audit: 'none',
      idempotency: 'none',
      params: { projectId: uuid },
      query: housesQuery,
      responses: { 200: z.array(houseSchema), 400: null, 403: null, 404: null },
      handler: async ({ params, query, req }) => {
        const { rows, meta } = await c.constructionList.list(
          viewerOf(req),
          params.projectId,
          query,
        );
        return page(rows, meta);
      },
    },
  );

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/houses/summary',
    operationId: 'construction.houses.summary',
    summary:
      "How many of a construction project's houses stand at each stage in the caller's reach, with the paid volunteers who hold them",
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    responses: { 200: houseSummarySchema, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.constructionList.summary(viewerOf(req), params.projectId)),
  });

  defineRoute<HouseWorkersBody, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/projects/:projectId/house-workers',
    operationId: 'construction.workers.put',
    summary:
      'Gives up to 50 approved houses their paid volunteer, their Local daee or both, each house on its own',
    permission: 'volunteer.assign_project',
    scope: 'application',
    audit: 'application.bulk_workers',
    idempotency: 'header',
    rateLimit: 'sync',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: houseWorkersSchema,
    responses: { 200: bulkResponse, 403: null, 404: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      const outcome = await c.houseWorkers.assign(
        viewerOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok({ results: outcome.results });
    },
  });

  defineRoute<unknown, HouseWorkerCandidateQuery, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/house-worker-candidates',
    operationId: 'construction.workers.candidates',
    summary:
      "The project's paid volunteers and Local daees in the areas of the chosen houses, with the houses each holds and how many of the chosen ones each may take",
    permission: 'volunteer.assign_project',
    scope: 'application',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: houseWorkerCandidateQuery,
    responses: { 200: houseWorkerCandidatesSchema, 403: null, 404: null },
    handler: async ({ params, query, req }) =>
      ok(await c.houseWorkers.candidates(viewerOf(req), params.projectId, query.houseId)),
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/applications/:applicationId/construction',
    operationId: 'construction.progress.read',
    summary: "A house's stages with their state, and every update of it, newest first",
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    idempotency: 'none',
    params: { applicationId: uuid },
    responses: { 200: houseProgressSchema, 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.constructionProgress.read(viewerOf(req), params.applicationId)),
  });

  defineRoute<ConstructionUpdateBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/applications/:applicationId/construction',
    operationId: 'construction.progress.record',
    summary:
      "Records the day's progress of a house: its current stage going on, done or stuck (clientUuid is the idempotency key)",
    permission: 'progress.update',
    scope: 'application',
    audit: 'stage.progress',
    idempotency: 'clientUuid',
    params: { applicationId: uuid },
    body: constructionUpdateSchema,
    responses: { 200: houseProgressSchema, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req, res }) => {
      const made = await c.constructionProgress.record(viewerOf(req), params.applicationId, body);
      // the same update again answers what the first one wrote
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.house);
    },
  });

  defineRoute<unknown, unknown, { applicationId: string; updateId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/construction/updates/:updateId/withdraw',
    status: 200,
    operationId: 'construction.progress.withdraw',
    summary: "Takes back the caller's own latest update of a house, on the day of the update",
    permission: 'progress.update',
    scope: 'application',
    audit: 'stage.withdrawn',
    idempotency: 'none',
    params: { applicationId: uuid, updateId: uuid },
    responses: { 200: houseProgressSchema, 401: null, 403: null, 404: null, 409: null },
    handler: async ({ params, req }) =>
      ok(
        await c.constructionProgress.withdraw(viewerOf(req), params.applicationId, params.updateId),
      ),
  });

  defineRoute<StepBackBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/construction/step-back',
    status: 200,
    operationId: 'construction.progress.stepBack',
    summary: 'An official moves a house back to a finished stage, with the reason',
    permission: 'progress.update',
    scope: 'application',
    audit: 'stage.stepped_back',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { applicationId: uuid },
    body: stepBackSchema,
    responses: {
      200: houseProgressSchema,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req }) =>
      ok(
        await c.constructionProgress.stepBack(
          viewerOf(req),
          params.applicationId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/construction/complete',
    status: 200,
    operationId: 'construction.complete',
    summary: 'An official completes a finished house; its fixed cost is spent once',
    permission: 'application.review',
    scope: 'application',
    audit: 'application.completed',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { applicationId: uuid },
    responses: { 200: houseProgressSchema, 401: null, 403: null, 404: null, 409: null, 412: null },
    handler: async ({ params, req }) =>
      ok(
        await c.constructionCompletion.complete(
          viewerOf(req),
          params.applicationId,
          req.get('if-match'),
        ),
      ),
  });

  defineRoute<SuccessionBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/construction/succession',
    status: 200,
    operationId: 'construction.succession',
    summary:
      'The final approver decides on a house whose owner died or moved away: who in the family receives it, or that it is not built',
    permission: 'application.approve',
    scope: 'application',
    audit: 'house.succession_decided',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { applicationId: uuid },
    body: successionSchema,
    responses: {
      200: houseProgressSchema,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req }) =>
      ok(
        await c.constructionSuccession.decide(
          viewerOf(req),
          params.applicationId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  return router;
}
