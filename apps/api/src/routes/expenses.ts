import {
  CLAIM_STATES,
  type ClaimCreate,
  claimCreateSchema,
  type ClaimDecisionBody,
  claimDecisionSchema,
  type ClaimItems,
  claimItemsSchema,
  type ClaimPayment,
  claimPaymentSchema,
  PAYMENT_TYPES,
  type ProjectPayment,
  projectPaymentSchema,
  type Reconcile,
  reconcileSchema,
  type ReturnCancel,
  returnCancelSchema,
  VOUCHER_KINDS,
  type VoucherSubmit,
  voucherSubmitSchema,
} from '@css/shared/expenses';
import {
  FUND_SOURCES,
  LEDGER_BUCKETS,
  LEDGER_REFERENCES,
  USED_BUCKETS,
} from '@css/shared/projects';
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

export const paymentView = z.object({
  id: uuid,
  projectId: uuid,
  applicationId: uuid.nullable(),
  expenseClaimId: uuid.nullable(),
  type: z.enum(PAYMENT_TYPES),
  paidOn: z.string(),
  amount,
  methodCode: z.string(),
  transactionId: z.string().nullable(),
  recordedByName: z.string(),
  reconciledAt: z.string().nullable(),
  cancelled: z.object({ at: z.string(), byName: z.string(), reason: z.string() }).nullable(),
  createdAt: z.string(),
});
/** A self-reliance family waiting for its support (contract `SupportDue`). */
export const supportDueView = z.object({
  applicationId: uuid,
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  passedOn: z.string(),
  amount: amount.nullable(),
});
export const voucherView = z.object({
  id: uuid,
  projectId: uuid,
  applicationId: uuid.nullable(),
  kind: z.enum(VOUCHER_KINDS),
  amount,
  status: z.enum(['submitted', 'verified', 'rejected']),
  submittedByName: z.string(),
  verifiedAt: z.string().nullable(),
  createdAt: z.string(),
});
const paymentListQuery = listQuery.extend({ type: z.enum(PAYMENT_TYPES).optional() });
/** One claim as the office reads it, with its payment once one is recorded. */
export const officeClaimDetailView = officeClaimView.extend({ payment: paymentView.nullable() });

/** The money paid ahead: the buckets it moved through, what came back and what is still out. */
const paidAheadMoney = {
  advances: amount,
  vouchersSubmitted: amount,
  vouchersVerified: amount,
  actualExpense: amount,
  returned: amount,
  received: amount,
  outstanding: amount,
};
/** The money paid ahead for one application (contract `PaidAheadRow`). */
export const paidAheadRowView = z.object({
  applicationId: uuid,
  appNo: z.string().nullable(),
  status: z.string(),
  outcome: z.string().nullable(),
  ...paidAheadMoney,
});
export const accountView = z.object({
  projectId: uuid,
  planned: amount.nullable(),
  usedBucket: z.enum(USED_BUCKETS),
  used: amount,
  remaining: amount,
  remainingAfterApproved: amount,
  exceededBy: amount,
  beneficiaryCost: z.object({
    costPerBeneficiary: amount.nullable(),
    targetBeneficiaries: z.number().int().nullable(),
    approved: amount,
    spent: amount,
  }),
  operationalExpenses: z.object({ claimed: amount, verified: amount, paid: amount }),
  buckets: z.object(
    Object.fromEntries(LEDGER_BUCKETS.map((b) => [b, amount])) as Record<
      (typeof LEDGER_BUCKETS)[number],
      typeof amount
    >,
  ),
  paidAhead: z
    .object({
      ...paidAheadMoney,
      applicationsOutstanding: z.number().int(),
    })
    .nullable(),
  fund: z
    .object({
      id: uuid,
      source: z.enum(FUND_SOURCES),
      label: z.string().nullable(),
      amount,
    })
    .nullable(),
});
export const ledgerRowView = z.object({
  id: uuid,
  applicationId: uuid.nullable(),
  bucket: z.enum(LEDGER_BUCKETS),
  amount,
  referenceType: z.enum(LEDGER_REFERENCES),
  referenceId: uuid,
  reversesId: uuid.nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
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
export function expensesRouter(
  deps: RouteDeps,
  c: Pick<
    Container,
    'expenseClaims' | 'payments' | 'vouchers' | 'idempotency' | 'projectAccount' | 'supportDue'
  >,
): Router {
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
    summary:
      'The sent expense claims of the volunteers of the caller areas of the project, newest first, without the claimant mobile or bank details',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: officeListQuery,
    responses: { 200: z.array(claimView), 401: null, 403: null, 404: null, 422: null },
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
    summary:
      'One sent expense claim of a volunteer of the caller areas, with the bank details and its payment',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { claimId: uuid },
    responses: { 200: officeClaimDetailView, 401: null, 403: null, 404: null },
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

  // ---- the payments and the vouchers

  defineRoute<ClaimPayment, unknown, { claimId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/expense-claims/:claimId/payment',
    status: 201,
    operationId: 'money.payment.claim',
    summary:
      'Record the payment of a verified claim, its verified total exactly, once (Idempotency-Key), never an own claim',
    permission: 'payment.record',
    scope: 'project',
    audit: 'payment.record',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { claimId: uuid },
    body: claimPaymentSchema,
    responses: {
      200: paymentView,
      201: paymentView,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const outcome = await c.payments.payClaim(
        viewerOf(req),
        params.claimId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok(outcome.payment);
    },
  });

  defineRoute<ProjectPayment, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/payments',
    status: 201,
    operationId: 'money.payment.create',
    summary:
      "Record a beneficiary's support or an advance on an application of a running project, or money of its advances that came back on a project in any state, once (Idempotency-Key)",
    permission: 'payment.record',
    scope: 'application',
    audit: 'payment.record',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: projectPaymentSchema,
    responses: {
      200: paymentView,
      201: paymentView,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const outcome = await c.payments.payProject(
        viewerOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok(outcome.payment);
    },
  });

  defineRoute<Reconcile, unknown, { paymentId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/payments/:paymentId/reconcile',
    status: 200,
    operationId: 'money.payment.reconcile',
    summary: 'Reconcile an advance once with its actual expense; the rest is returned',
    permission: 'payment.record',
    scope: 'application',
    audit: 'payment.reconcile',
    idempotency: 'none',
    params: { paymentId: uuid },
    body: reconcileSchema,
    responses: { 200: paymentView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.payments.reconcile(viewerOf(req), params.paymentId, body)),
  });

  defineRoute<ReturnCancel, unknown, { paymentId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/payments/:paymentId/cancel',
    status: 200,
    operationId: 'money.payment.cancelReturn',
    summary:
      'Cancel a wrong record of returned money once, with a reason; the record is kept and no longer counts',
    permission: 'payment.cancel_return',
    scope: 'project',
    audit: 'payment.return_cancelled',
    idempotency: 'none',
    params: { paymentId: uuid },
    body: returnCancelSchema,
    responses: { 200: paymentView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.payments.cancelReturn(viewerOf(req), params.paymentId, body)),
  });

  defineRoute<unknown, PageQuery & { type?: string }, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/payments',
    operationId: 'money.payment.list',
    summary: 'The payments of a project the caller reaches, newest first, of one type or of all',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: paymentListQuery,
    responses: { 200: z.array(paymentView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.payments.list(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, PageQuery, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/support-due',
    operationId: 'money.support_due.list',
    summary:
      'The self-reliance families whose beneficiary passed the final exam and whose support is still to be paid, oldest first',
    permission: 'payment.record',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: listQuery,
    responses: { 200: z.array(supportDueView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.supportDue.list(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  // ---- the account

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/account',
    operationId: 'money.account.read',
    summary:
      "A project's account: planned, used and remaining, the two lines, every bucket and the fund",
    permission: 'budget.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    responses: { 200: accountView, 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.projectAccount.account(viewerOf(req), params.projectId)),
  });

  defineRoute<unknown, PageQuery, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/account/applications',
    operationId: 'money.account.paidAhead',
    summary:
      'The money paid ahead per application of a project: advances, vouchers, actual expense, returned, received and still out',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: listQuery,
    responses: { 200: z.array(paidAheadRowView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.projectAccount.paidAhead(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<unknown, PageQuery, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/ledger',
    operationId: 'money.ledger.list',
    summary: 'The budget ledger rows of a project, newest first, with who wrote each',
    permission: 'ledger.view',
    scope: 'project',
    audit: 'none',
    idempotency: 'none',
    params: { projectId: uuid },
    query: listQuery,
    responses: { 200: z.array(ledgerRowView), 401: null, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) => {
      const result = await c.projectAccount.ledger(viewerOf(req), params.projectId, query);
      return page(result.rows, result.meta);
    },
  });

  defineRoute<VoucherSubmit, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/vouchers',
    status: 201,
    operationId: 'money.voucher.submit',
    summary: 'Submit a voucher of an application of a running project the caller reaches',
    permission: 'voucher.submit',
    scope: 'application',
    audit: 'voucher.submit',
    idempotency: 'clientUuid',
    params: { projectId: uuid },
    body: voucherSubmitSchema,
    responses: {
      200: voucherView,
      201: voucherView,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const result = await c.vouchers.submit(viewerOf(req), params.projectId, body);
      if (result.replay) c.idempotency.markReplay(res);
      return ok(result.value);
    },
  });

  defineRoute<unknown, unknown, { voucherId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/vouchers/:voucherId/verify',
    status: 200,
    operationId: 'money.voucher.verify',
    summary: 'Verify a voucher once and lock it, never one the caller submitted',
    permission: 'voucher.verify',
    scope: 'application',
    audit: 'voucher.verify',
    idempotency: 'none',
    params: { voucherId: uuid },
    body: z.strictObject({}),
    responses: { 200: voucherView, 401: null, 403: null, 404: null, 409: null },
    handler: async ({ params, req }) =>
      ok(await c.vouchers.verify(viewerOf(req), params.voucherId)),
  });

  return router;
}
