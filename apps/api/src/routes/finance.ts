import { FUND_SOURCES, PROJECT_STATUSES } from '@css/shared/projects';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { pageQuery, type PageQuery } from '../core/pagination.js';
import { ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import {
  FINANCE_FILTERS,
  FUND_SOURCES_FILTER,
  type FundSourcesFilter,
} from '../services/finance-lists.js';
import { officeClaimView, paymentView, voucherView } from './expenses.js';

const uuid = z.uuid();

const amount = z.string();
const bilingual = z.object({ bn: z.string(), en: z.string() });
const projectRef = z.object({ code: z.string(), year: z.number().int(), name: bilingual });

const paged = pageQuery.omit({ sort: true, include: true });
const projectsQuery = paged.extend(FINANCE_FILTERS.budgets.shape);
const claimsQuery = paged.extend(FINANCE_FILTERS.expense_claims.shape);
const paymentsQuery = paged.extend(FINANCE_FILTERS.payments.shape);
const vouchersQuery = paged.extend(FINANCE_FILTERS.vouchers.shape);

const financeProjectView = z.object({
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
  used: amount,
  remaining: amount,
  expenseClaimed: amount,
  expensePaid: amount,
});
const fundTotalView = z.object({
  source: z.enum(FUND_SOURCES),
  label: z.string().nullable(),
  projects: z.number().int(),
  planned: amount,
  allocated: amount,
  used: amount,
  remaining: amount,
  advance: amount,
  expenseClaimed: amount,
  expensePaid: amount,
});
const financeClaimView = officeClaimView.extend({ project: projectRef });
const financePaymentView = paymentView.extend({ project: projectRef });
const financeVoucherView = voucherView.extend({ project: projectRef });

const viewerOf = (req: AuthedRequest) => ({ principal: principalOf(req), scope: scopeOf(req) });

type Query<S extends z.ZodType> = PageQuery & z.infer<S>;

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

  defineRoute<unknown, Query<typeof FINANCE_FILTERS.budgets>>(router, deps, {
    ...op,
    path: '/finance/projects',
    operationId: 'money.finance.projects',
    summary: "Every project's budget the caller reaches, newest first",
    permission: 'budget.view',
    query: projectsQuery,
    responses: { 200: z.array(financeProjectView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.projects(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, FundSourcesFilter>(router, deps, {
    ...op,
    path: '/finance/fund-sources',
    operationId: 'money.finance.fund_sources',
    summary: 'The money of the projects the caller reaches whole, summed by fund source',
    permission: 'budget.view',
    query: FUND_SOURCES_FILTER,
    responses: { 200: z.array(fundTotalView), ...errors },
    handler: async ({ query, req }) => ok(await c.financeLists.fundSources(viewerOf(req), query)),
  });

  defineRoute<unknown, Query<typeof FINANCE_FILTERS.expense_claims>>(router, deps, {
    ...op,
    path: '/finance/expense-claims',
    operationId: 'money.finance.claims',
    summary: 'The sent expense claims the caller reaches across the projects, newest first',
    permission: 'ledger.view',
    sensitiveFields: ['volunteer.bank'],
    query: claimsQuery,
    responses: { 200: z.array(financeClaimView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.claims(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, Query<typeof FINANCE_FILTERS.payments>>(router, deps, {
    ...op,
    path: '/finance/payments',
    operationId: 'money.finance.payments',
    summary: 'The payments the caller reaches across the projects, newest first',
    permission: 'ledger.view',
    query: paymentsQuery,
    responses: { 200: z.array(financePaymentView), ...errors },
    handler: async ({ query, req }) => {
      const result = await c.financeLists.payments(viewerOf(req), query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, Query<typeof FINANCE_FILTERS.vouchers>>(router, deps, {
    ...op,
    path: '/finance/vouchers',
    operationId: 'money.finance.vouchers',
    summary: 'The vouchers the caller reaches across the projects, newest first',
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
