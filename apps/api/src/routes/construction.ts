import {
  type HouseFilter,
  houseFilterSchema,
  type HouseWorkerCandidateQuery,
  houseWorkerCandidateQuery,
  type HouseWorkersBody,
  houseWorkersSchema,
} from '@css/shared/construction';
import { Router } from 'express';
import { z } from 'zod';
import { bulkResponse } from '../applications/bulk.js';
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

/** House construction (openapi tag construction): the approved houses and their people. */
export function constructionRouter(
  deps: RouteDeps,
  c: Pick<Container, 'constructionList' | 'houseWorkers' | 'idempotency'>,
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

  return router;
}
