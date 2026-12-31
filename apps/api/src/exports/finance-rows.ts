import type { FinanceList } from '@css/shared/exports';
import type { z } from 'zod';
import type { Scope } from '../access/scope.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  budgetAccounts,
  budgetFigures,
  type BudgetsFilter,
  budgetsWhere,
  type ClaimsFilter,
  claimsWhere,
  FINANCE_FILTERS,
  type FundSourcesFilter,
  fundSourcesWhere,
  fundTotalRows,
  type PaymentsFilter,
  paymentsWhere,
  PROJECT_FUND,
  type VouchersFilter,
  vouchersWhere,
  wholeProjects,
} from '../services/finance-lists.js';

/** The read permission of each money list, as its page asks for it. */
export const FINANCE_READ: Readonly<Record<FinanceList, string>> = {
  budgets: 'budget.view',
  expense_claims: 'ledger.view',
  payments: 'ledger.view',
  vouchers: 'ledger.view',
  fund_sources: 'budget.view',
};

/** The permission a money list needs to leave in a file, beside the list's own and `export.list`. */
export const FINANCE_EXPORT = 'export.finance';

/** The filters of a money list, read by the list's own schema (unknown keys dropped). */
export function financeFilterSchema(list: FinanceList): z.ZodType<Record<string, unknown>> {
  // eslint-disable-next-line security/detect-object-injection -- typed union key into a constant table
  return FINANCE_FILTERS[list];
}

/**
 * The rows of a money list with these filters, inside the projects a scope reaches whole; the
 * filters are those `financeFilterSchema` of the same list has read.
 */
export function financeWhere(
  list: FinanceList,
  scope: Scope,
  filters: Record<string, unknown>,
): unknown {
  switch (list) {
    case 'budgets':
      return budgetsWhere(scope, filters as BudgetsFilter);
    case 'expense_claims':
      return claimsWhere(scope, filters as ClaimsFilter);
    case 'payments':
      return paymentsWhere(scope, filters as PaymentsFilter);
    case 'vouchers':
      return vouchersWhere(scope, filters as VouchersFilter);
    case 'fund_sources':
      return fundSourcesWhere(scope, filters as FundSourcesFilter);
  }
}

/** Every row of a money list a scope reaches, whatever the filters: its projects reached whole. */
export function financeReach(list: FinanceList, scope: Scope): unknown {
  const whole = wholeProjects(scope);
  return list === 'budgets' || list === 'fund_sources' ? whole : { project: whole };
}

/** The rows a frozen query of a money list selects, counted in the caller's transaction. */
export function financeCount(tx: Tx, list: FinanceList, where: unknown): Promise<number> {
  switch (list) {
    case 'budgets':
      return tx.project.count({ where: where as Prisma.ProjectWhereInput });
    case 'expense_claims':
      return tx.expenseClaim.count({ where: where as Prisma.ExpenseClaimWhereInput });
    case 'payments':
      return tx.payment.count({ where: where as Prisma.PaymentWhereInput });
    case 'vouchers':
      return tx.voucher.count({ where: where as Prisma.VoucherWhereInput });
    case 'fund_sources':
      return fundCount(tx, where as Prisma.ProjectWhereInput);
  }
}

/** How many rows the money by fund source has: one per kind of fund and per named donor. */
async function fundCount(tx: Tx, where: Prisma.ProjectWhereInput): Promise<number> {
  const projects = await tx.project.findMany({
    where,
    select: { fundSourcesProject: PROJECT_FUND },
  });
  return new Set(
    projects.map((p) => {
      const fund = p.fundSourcesProject[0];
      return fundKey(fund?.source ?? '', fund?.label ?? null);
    }),
  ).size;
}

/** The row id of a fund's totals: its kind, with the donor's name for a named donor. */
const fundKey = (source: string, label: string | null) =>
  source === 'donor' ? `donor:${label ?? ''}` : source;

/** The ids among these that a filter of the money list selects. */
export async function financeIdsWithin(
  prisma: PrismaService,
  list: FinanceList,
  ids: string[],
  where: unknown,
): Promise<string[]> {
  const select = { id: true } as const;
  // a row of the money by fund source sums whole projects and carries no protected class, so no
  // reach takes a part of it away
  if (list === 'fund_sources') return ids;
  const among = { id: { in: ids } };
  let rows: { id: string }[];
  switch (list) {
    case 'budgets':
      rows = await prisma.project.findMany({
        where: { AND: [among, where as Prisma.ProjectWhereInput] },
        select,
      });
      break;
    case 'expense_claims':
      rows = await prisma.expenseClaim.findMany({
        where: { AND: [among, where as Prisma.ExpenseClaimWhereInput] },
        select,
      });
      break;
    case 'payments':
      rows = await prisma.payment.findMany({
        where: { AND: [among, where as Prisma.PaymentWhereInput] },
        select,
      });
      break;
    case 'vouchers':
      rows = await prisma.voucher.findMany({
        where: { AND: [among, where as Prisma.VoucherWhereInput] },
        select,
      });
      break;
  }
  return rows.map((r) => r.id);
}

type Cells = Record<
  string,
  string | number | boolean | Date | null | { code: string; source: FinanceSource }
>;

/** The code lists of the money lists' coded columns. */
export type FinanceSource =
  | 'project.status'
  | 'fund.source'
  | 'claim.status'
  | 'payment.type'
  | 'voucher.status'
  | 'voucher.kind';

const PROJECT = { select: { nameBn: true, nameEn: true } } as const;

const amount = (d: { toFixed: (n: number) => string } | null): number | null =>
  d === null ? null : Number(d.toFixed(2));
const money = (text: string | null): number | null => (text === null ? null : Number(text));
const coded = (code: string | null, source: FinanceSource) =>
  code === null ? null : { code, source };

/**
 * The next rows of a money list after a row id (the first ones without), newest first by id, as
 * cells by column id; the caller masks the protected ones.
 */
export async function financeRows(
  prisma: PrismaService,
  list: FinanceList,
  frozenWhere: unknown,
  after: string | null,
  size: number,
  locale: 'bn' | 'en',
): Promise<{ rows: { id: string; cells: Cells }[]; last: string | null }> {
  const en = locale === 'en';
  const name = (p: { nameBn: string; nameEn: string }) => (en ? p.nameEn : p.nameBn);
  const page = <W>(where: W) => ({
    where: (after ? { AND: [where, { id: { lt: after } }] } : where) as W,
    orderBy: { id: 'desc' as const },
    take: size,
  });
  let rows: { id: string; cells: Cells }[];
  if (list === 'fund_sources') {
    // one row per fund, all read at once; a later batch starts after the row it ended on
    const totals = await fundTotalRows(prisma, frozenWhere as Prisma.ProjectWhereInput);
    const all = totals.map((t) => ({
      id: fundKey(t.source, t.label),
      cells: {
        source: coded(t.source, 'fund.source'),
        label: t.label,
        projects: t.projects,
        planned: money(t.planned),
        allocated: money(t.allocated),
        used: money(t.used),
        remaining: money(t.remaining),
        advance: money(t.advance),
        expense_claimed: money(t.expenseClaimed),
        expense_paid: money(t.expensePaid),
      },
    }));
    const start = after === null ? 0 : all.findIndex((r) => r.id === after) + 1;
    rows = start === 0 && after !== null ? [] : all.slice(start, start + size);
  } else if (list === 'budgets') {
    const found = await prisma.project.findMany({
      ...page(frozenWhere as Prisma.ProjectWhereInput),
      select: {
        id: true,
        code: true,
        year: true,
        nameBn: true,
        nameEn: true,
        status: true,
        costPerBeneficiary: true,
        targetBeneficiaries: true,
        program: PROJECT,
        fundSourcesProject: PROJECT_FUND,
      },
    });
    const sums = await budgetAccounts(
      prisma,
      found.map((p) => p.id),
    );
    rows = found.map((p) => {
      const figures = budgetFigures(sums.get(p.id), p);
      const fund = p.fundSourcesProject[0] ?? null;
      return {
        id: p.id,
        cells: {
          code: p.code,
          name: name(p),
          program: name(p.program),
          status: coded(p.status, 'project.status'),
          fund: coded(fund?.source ?? null, 'fund.source'),
          planned: money(figures.planned),
          allocated: money(figures.allocated),
          approved: money(figures.approved),
          spent: money(figures.spent),
          used: money(figures.used),
          remaining: money(figures.remaining),
          expense_claimed: money(figures.expenseClaimed),
          expense_paid: money(figures.expensePaid),
          year: p.year,
          fund_label: fund?.label ?? null,
        },
      };
    });
  } else if (list === 'expense_claims') {
    const found = await prisma.expenseClaim.findMany({
      ...page(frozenWhere as Prisma.ExpenseClaimWhereInput),
      select: {
        id: true,
        status: true,
        total: true,
        verifiedTotal: true,
        submittedAt: true,
        decidedAt: true,
        decidedByRef: { select: { displayName: true } },
        project: PROJECT,
        volunteer: {
          select: {
            bankName: true,
            bankAccountName: true,
            bankAccountNumber: true,
            bankBranchName: true,
            bankRoutingNumber: true,
            user: { select: { displayName: true, mobile: true } },
          },
        },
      },
    });
    rows = found.map((c) => ({
      id: c.id,
      cells: {
        project: name(c.project),
        claimant: c.volunteer.user.displayName,
        status: coded(c.status, 'claim.status'),
        total: amount(c.total),
        verified_total: amount(c.verifiedTotal),
        submitted: c.submittedAt,
        decided: c.decidedAt,
        decided_by: c.decidedByRef?.displayName ?? null,
        mobile: c.volunteer.user.mobile,
        bank_name: c.volunteer.bankName,
        bank_account_name: c.volunteer.bankAccountName,
        bank_account_number: c.volunteer.bankAccountNumber,
        bank_branch_name: c.volunteer.bankBranchName,
        bank_routing_number: c.volunteer.bankRoutingNumber,
      },
    }));
  } else if (list === 'payments') {
    const found = await prisma.payment.findMany({
      ...page(frozenWhere as Prisma.PaymentWhereInput),
      select: {
        id: true,
        type: true,
        amount: true,
        methodCode: true,
        transactionId: true,
        paidOn: true,
        reconciledAt: true,
        cancelledAt: true,
        method: { select: { labelBn: true, labelEn: true } },
        recordedByRef: { select: { displayName: true } },
        project: PROJECT,
        application: { select: { appNo: true } },
        expenseClaim: {
          select: { volunteer: { select: { user: { select: { displayName: true } } } } },
        },
      },
    });
    rows = found.map((p) => ({
      id: p.id,
      cells: {
        project: name(p.project),
        type: coded(p.type, 'payment.type'),
        // a claim's volunteer, or the application a beneficiary's support or an advance belongs to
        payee: p.expenseClaim?.volunteer.user.displayName ?? p.application?.appNo ?? null,
        amount: amount(p.amount),
        method: p.method ? (en ? p.method.labelEn : p.method.labelBn) : p.methodCode,
        transaction_id: p.transactionId,
        paid_on: p.paidOn,
        recorded_by: p.recordedByRef.displayName,
        reconciled: p.reconciledAt,
        // set on a cancelled record of returned money, which counts no more
        cancelled: p.cancelledAt,
      },
    }));
  } else {
    const found = await prisma.voucher.findMany({
      ...page(frozenWhere as Prisma.VoucherWhereInput),
      select: {
        id: true,
        kind: true,
        amount: true,
        status: true,
        createdAt: true,
        verifiedAt: true,
        submittedByRef: { select: { displayName: true } },
        project: PROJECT,
        application: { select: { appNo: true } },
      },
    });
    rows = found.map((v) => ({
      id: v.id,
      cells: {
        project: name(v.project),
        application: v.application?.appNo ?? null,
        kind: coded(v.kind, 'voucher.kind'),
        amount: amount(v.amount),
        status: coded(v.status, 'voucher.status'),
        submitted: v.createdAt,
        submitted_by: v.submittedByRef.displayName,
        verified: v.verifiedAt,
      },
    }));
  }
  return { rows, last: rows.at(-1)?.id ?? null };
}
