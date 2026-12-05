import {
  CLAIM_STATES,
  type ClaimCreate,
  claimCreateSchema,
  type ClaimDecisionBody,
  claimDecisionSchema,
  type ClaimItems,
  claimItemsSchema,
} from '@css/shared/expenses';
import { Router } from 'express';
import { z } from 'zod';
import { sensitive } from '../access/field-mask.js';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { pageQuery, type PageQuery } from '../core/pagination.js';
import { ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';

const uuid = z.uuid();
const amount = z.string();
export const claimView = z.object({
  id: uuid,
  projectId: uuid,
  volunteerId: uuid,
  volunteerName: z.string(),
  status: z.enum(CLAIM_STATES),
  total: amount,
  verifiedTotal: amount.nullable(),
  items: z.array(
    z.object({
      id: uuid,
      categoryCode: z.string(),
      amount,
      description: z.string().nullable(),
      voucherFileId: uuid.nullable(),
      verifiedAmount: amount.nullable(),
      verifiedReason: z.string().nullable(),
    }),
  ),
  submittedAt: z.string().nullable(),
  returnedReason: z.string().nullable(),
  rejectedReason: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decidedByName: z.string().nullable(),
  createdAt: z.string(),
  version: z.string(),
});
export const officeClaimView = claimView.extend({
  claimant: z.object({
    mobile: z.string().nullable(),
    bank: sensitive(
      z
        .object({
          bankName: z.string().nullable(),
          accountName: z.string().nullable(),
          accountNumber: z.string().nullable(),
          branchName: z.string().nullable(),
          routingNumber: z.string().nullable(),
        })
        .nullable(),
      'volunteer.bank',
    ).optional(),
  }),
});
const listQuery = pageQuery.omit({ sort: true, include: true });
const ownListQuery = listQuery.extend({ projectId: uuid.optional() });
const officeListQuery = listQuery.extend({
  status: z.enum(CLAIM_STATES.filter((s) => s !== 'draft') as [string, ...string[]]).optional(),
});

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

/** One claim, its version also as the ETag a later write carries back in If-Match. */
function withEtag<T extends { version: string }>(
  res: { setHeader: (k: string, v: string) => void },
  claim: T,
) {
  res.setHeader('ETag', claim.version);
  return ok(claim, { etag: claim.version });
}

/**
 * A volunteer's expense claims (openapi tag money): the volunteer fills, corrects and sends the own
 * claims of a project they work on; the officials of the volunteer's area and the Finance Team
 * read the sent ones, and the officials verify, send back or reject them.
 */
export function expensesRouter(deps: RouteDeps, c: Pick<Container, 'expenseClaims'>): Router {
  const router = Router();
  const op = { tag: 'money', rateLimit: 'default' as const };

  // ---- the volunteer

  defineRoute<ClaimCreate, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/expense-claims',
    status: 201,
    operationId: 'money.claim.create',
    summary: 'Start an own expense claim on a running project the caller works on',
    permission: 'expense.claim.submit',
    scope: 'self',
    audit: 'expense.claim_created',
    idempotency: 'none',
    params: { projectId: uuid },
    body: claimCreateSchema,
    responses: { 201: claimView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req, res }) =>
      withEtag(res, await c.expenseClaims.create(principalOf(req), params.projectId, body)),
  });

  defineRoute<ClaimItems, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/expense-claims/:claimId',
    operationId: 'money.claim.items',
    summary: 'Replace the items of an own draft or of an own claim sent back (If-Match)',
    permission: 'expense.claim.submit',
    scope: 'self',
    audit: 'expense.claim_updated',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { claimId: uuid },
    body: claimItemsSchema,
    responses: {
      200: claimView,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) =>
      withEtag(
        res,
        await c.expenseClaims.replaceItems(
          principalOf(req),
          params.claimId,
          req.get('if-match'),
          body.items,
        ),
      ),
  });

  defineRoute<unknown, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/expense-claims/:claimId/submit',
    status: 200,
    operationId: 'money.claim.submit',
    summary: 'Send an own draft, or an own claim sent back once corrected, to the office',
    permission: 'expense.claim.submit',
    scope: 'self',
    audit: 'expense.claim_submitted',
    idempotency: 'none',
    params: { claimId: uuid },
    body: z.strictObject({}),
    responses: { 200: claimView, 401: null, 403: null, 404: null, 409: null },
    handler: async ({ params, req, res }) =>
      withEtag(res, await c.expenseClaims.submit(principalOf(req), params.claimId)),
  });

  defineRoute<unknown, PageQuery & { projectId?: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/me/expense-claims',
    operationId: 'money.claim.ownList',
    summary: 'The caller own expense claims, newest first, of one project or of all',
    permission: 'expense.claim.submit',
    scope: 'self',
    audit: 'none',
    idempotency: 'none',
    query: ownListQuery,
    responses: { 200: z.array(claimView), 401: null, 403: null, 422: null },
    handler: async ({ query, req }) => {
      const result = await c.expenseClaims.ownList(principalOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/me/expense-claims/:claimId',
    operationId: 'money.claim.own',
    summary: 'One own expense claim with its items and the office decision',
    permission: 'expense.claim.submit',
    scope: 'self',
    audit: 'none',
    idempotency: 'none',
    params: { claimId: uuid },
    responses: { 200: claimView, 401: null, 403: null, 404: null },
    handler: async ({ params, req, res }) =>
      withEtag(res, await c.expenseClaims.own(principalOf(req), params.claimId)),
  });

  // ---- the office

  defineRoute<unknown, PageQuery & { status?: string }, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/expense-claims',
    operationId: 'money.claim.list',
    sensitiveFields: ['volunteer.bank'],
    summary:
      'The sent expense claims of the volunteers of the caller areas of the project, newest first',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: officeListQuery,
    responses: { 200: z.array(officeClaimView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.expenseClaims.list(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/expense-claims/:claimId',
    operationId: 'money.claim.get',
    sensitiveFields: ['volunteer.bank'],
    summary: 'One sent expense claim of a volunteer of the caller areas, with the bank details',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { claimId: uuid },
    responses: { 200: officeClaimView, 401: null, 403: null, 404: null },
    handler: async ({ params, req, res }) =>
      withEtag(res, await c.expenseClaims.get(viewerOf(req), params.claimId)),
  });

  defineRoute<ClaimDecisionBody, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/expense-claims/:claimId/decision',
    status: 200,
    operationId: 'money.claim.decide',
    sensitiveFields: ['volunteer.bank'],
    summary:
      'Verify a sent claim with an amount per item, send it back or reject it with reason (If-Match), never an own claim',
    permission: 'expense.claim.verify',
    scope: 'project',
    audit: 'expense.claim_decided',
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { claimId: uuid },
    body: claimDecisionSchema,
    responses: {
      200: officeClaimView,
      401: null,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) =>
      withEtag(
        res,
        await c.expenseClaims.decide(viewerOf(req), params.claimId, req.get('if-match'), body),
      ),
  });

  return router;
}
