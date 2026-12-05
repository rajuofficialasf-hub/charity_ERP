import { CLAIM_STATES, PAYMENT_TYPES } from '@css/shared/expenses';
import { FUND_SOURCES, PROJECT_STATUSES } from '@css/shared/projects';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { pageQuery, type PageQuery } from '../core/pagination.js';
import { page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import type { FinanceFilter } from '../services/finance-lists.js';
import { officeClaimView, paymentView, voucherView } from './expenses.js';

const uuid = z.uuid();
const day = z.iso.date();
const amount = z.string();
const bilingual = z.object({ bn: z.string(), en: z.string() });
const projectRef = z.object({ code: z.string(), year: z.number().int(), name: bilingual });

const filters = pageQuery.omit({ sort: true, include: true }).extend({
  programId: uuid.optional(),
  projectId: uuid.optional(),
  from: day.optional(),
  to: day.optional(),
});
// a project has no day of its own to filter on
const projectsQuery = filters
  .omit({ from: true, to: true })
  .extend({ status: z.enum(PROJECT_STATUSES).optional() });
const claimsQuery = filters.extend({
  status: z.enum(CLAIM_STATES.filter((s) => s !== 'draft') as [string, ...string[]]).optional(),
});
const paymentsQuery = filters.extend({
  type: z.enum(PAYMENT_TYPES).optional(),
  methodCode: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .optional(),
});
const vouchersQuery = filters.extend({
  status: z.enum(['submitted', 'verified', 'rejected']).optional(),
});

export const financeProjectView = z.object({
  id: uuid,
  code: z.string(),
  year: z.number().int(),
  name: bilingual,
  programName: bilingual,
  status: z.enum(PROJECT_STATUSES),
  fund: z.object({ source: z.enum(FUND_SOURCES), label: z.string().nullable() }).nullable(),
  planned: amount.nullable(),
  allocated: amount,
  approved: amount,
  spent: amount,
  remaining: amount,
  expenseClaimed: amount,
  expensePaid: amount,
});
export const financeClaimView = officeClaimView.extend({ project: projectRef });
export const financePaymentView = paymentView.extend({ project: projectRef });
export const financeVoucherView = voucherView.extend({ project: projectRef });

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

type Filtered<T> = PageQuery & FinanceFilter & T;

/**
 * The Finance Team's lists (openapi tag money): every project's budget, the volunteers' claims,
 * the payments and the vouchers across the projects the reader reaches whole. They only read.
 */
export function financeRouter(deps: RouteDeps, c: Pick<Container, 'financeLists'>): Router {
  const router = Router();
  const op = {
    tag: 'money',
    rateLimit: 'default' as const,
    method: 'get' as const,
    scope: 'project' as const,
    audit: 'none' as const,
    idempotency: 'none' as const,
  };
  const errors = { 401: null, 403: null, 422: null } as const;

  defineRoute<unknown, Filtered<{ status?: string }>>(router, deps, {
    ...op,
    path: '/finance/projects',
    operationId: 'money.finance.projects',
    summary: "Every project's budget the caller reaches whole, newest first",
    permission: 'budget.view',
    query: projectsQuery,
    responses: { 200: z.array(financeProjectView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.projects(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, Filtered<{ status?: string }>>(router, deps, {
    ...op,
    path: '/finance/expense-claims',
    operationId: 'money.finance.claims',
    summary: 'The sent expense claims of the projects the caller reaches whole, newest first',
    permission: 'ledger.view',
    sensitiveFields: ['volunteer.bank'],
    query: claimsQuery,
    responses: { 200: z.array(financeClaimView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.claims(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, Filtered<{ type?: string; methodCode?: string }>>(router, deps, {
    ...op,
    path: '/finance/payments',
    operationId: 'money.finance.payments',
    summary: 'The payments of the projects the caller reaches whole, newest first',
    permission: 'ledger.view',
    query: paymentsQuery,
    responses: { 200: z.array(financePaymentView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.payments(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, Filtered<{ status?: string }>>(router, deps, {
    ...op,
    path: '/finance/vouchers',
    operationId: 'money.finance.vouchers',
    summary: 'The vouchers of the projects the caller reaches whole, newest first',
    permission: 'ledger.view',
    query: vouchersQuery,
    responses: { 200: z.array(financeVoucherView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.vouchers(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  return router;
}
