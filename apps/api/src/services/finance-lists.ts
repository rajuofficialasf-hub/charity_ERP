import { CLAIM_STATES, PAYMENT_TYPES } from '@css/shared/expenses';
import type { FinanceList } from '@css/shared/exports';
import { accountOf, fromPaisa, PROJECT_STATUSES, plannedBudgetPaisa } from '@css/shared/projects';
import { z } from 'zod';
import { projectWhere, type Scope } from '../access/scope.js';
import type { Env } from '../config/env.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseRange,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { CLAIM, officeView } from './expense-claims.js';
import { PAYMENT, paymentView } from './payments.js';
import type { ProjectViewer } from './projects.js';
import { VOUCHER, voucherView } from './vouchers.js';

const SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'desc' }]);

const listFilter = z.object({
  programId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/**
 * The filters of each finance list, as its page sends them and as its export keeps them: a
 * program, a project and a range of days, with the list's own state, type or method. A project has
 * no day of its own to filter on.
 */
export const FINANCE_FILTERS = {
  budgets: listFilter
    .omit({ from: true, to: true })
    .extend({ status: z.enum(PROJECT_STATUSES).optional() }),
  expense_claims: listFilter.extend({
    status: z.enum(CLAIM_STATES.filter((s) => s !== 'draft') as [string, ...string[]]).optional(),
  }),
  payments: listFilter.extend({
    type: z.enum(PAYMENT_TYPES).optional(),
    methodCode: z
      .string()
      .regex(/^[a-z0-9_]{1,64}$/)
      .optional(),
  }),
  vouchers: listFilter.extend({ status: z.enum(['submitted', 'verified', 'rejected']).optional() }),
} as const satisfies Record<FinanceList, z.ZodType>;

/** The filters every finance list takes: a program, a project and a date range. */
export type FinanceFilter = z.infer<typeof listFilter>;
export type BudgetsFilter = z.infer<typeof FINANCE_FILTERS.budgets>;
export type ClaimsFilter = z.infer<typeof FINANCE_FILTERS.expense_claims>;
export type PaymentsFilter = z.infer<typeof FINANCE_FILTERS.payments>;
export type VouchersFilter = z.infer<typeof FINANCE_FILTERS.vouchers>;

const PROJECT_REF = { code: true, year: true, nameBn: true, nameEn: true } as const;
const projectRef = (p: { code: string; year: number; nameBn: string; nameEn: string }) => ({
  code: p.code,
  year: p.year,
  name: { bn: p.nameBn, en: p.nameEn },
});

/**
 * The projects a reader reaches whole: every project for a global reader, otherwise those of the
 * reader's programs and the projects granted whole. An official whose reach is an area reads the
 * money of those areas on each project's own account, never summed across projects here.
 */
export function wholeProjects(scope: Scope): Prisma.ProjectWhereInput {
  const i = scope.instances;
  if (i.global) return projectWhere(scope);
  return {
    AND: [
      projectWhere(scope),
      { OR: [{ programId: { in: i.programIds } }, { id: { in: i.projectIds } }] },
    ],
  };
}

/** The projects of the finance filters inside the reader's whole projects. */
function projectsOf(scope: Scope, filter: FinanceFilter): Prisma.ProjectWhereInput {
  return {
    AND: [
      wholeProjects(scope),
      ...(filter.programId ? [{ programId: filter.programId }] : []),
      ...(filter.projectId ? [{ id: filter.projectId }] : []),
    ],
  };
}

/** A calendar day range of a date column (a payment's day), inclusive at both ends. */
function dayRange(filter: FinanceFilter): { gte?: Date; lte?: Date } | undefined {
  // checks the two days the way every other range filter does
  if (!parseRange(filter.from, filter.to)) return undefined;
  return {
    ...(filter.from ? { gte: new Date(`${filter.from}T00:00:00Z`) } : {}),
    ...(filter.to ? { lte: new Date(`${filter.to}T00:00:00Z`) } : {}),
  };
}

/** The projects of the budgets list, of one state when asked. */
export function budgetsWhere(scope: Scope, filter: BudgetsFilter): Prisma.ProjectWhereInput {
  return {
    AND: [projectsOf(scope, filter), ...(filter.status ? [{ status: filter.status }] : [])],
  };
}

/** The sent claims of those projects, of one state when asked, by the day they were sent. */
export function claimsWhere(scope: Scope, filter: ClaimsFilter): Prisma.ExpenseClaimWhereInput {
  const sent = parseRange(filter.from, filter.to);
  return {
    project: projectsOf(scope, filter),
    status: filter.status ?? { not: 'draft' },
    ...(sent ? { submittedAt: sent } : {}),
  };
}

/** The payments of those projects, of one type or method when asked, by the day paid. */
export function paymentsWhere(scope: Scope, filter: PaymentsFilter): Prisma.PaymentWhereInput {
  const paid = dayRange(filter);
  return {
    project: projectsOf(scope, filter),
    ...(filter.type ? { type: filter.type } : {}),
    ...(filter.methodCode ? { methodCode: filter.methodCode } : {}),
    ...(paid ? { paidOn: paid } : {}),
  };
}

/** The vouchers of those projects, of one state when asked, by the day submitted. */
export function vouchersWhere(scope: Scope, filter: VouchersFilter): Prisma.VoucherWhereInput {
  const submitted = parseRange(filter.from, filter.to);
  return {
    project: projectsOf(scope, filter),
    ...(filter.status ? { status: filter.status } : {}),
    ...(submitted ? { createdAt: submitted } : {}),
  };
}

/**
 * The Finance Team's lists (docs/BUSINESS_RULES.md, the finance viewer): every project's budget,
 * the volunteers' claims, the payments and the vouchers across the projects the reader reaches
 * whole, newest first, with the filters of each. They only read.
 */
export class FinanceListsService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  /** Each project's budget: planned, allocated, approved, spent and remaining, and its two lines. */
  async projects(viewer: ProjectViewer, query: PageQuery & BudgetsFilter) {
    const result = await this.page(
      'projects',
      viewer,
      query,
      (w, take, o) =>
        this.prisma.project.findMany({
          where: w,
          orderBy: o,
          take,
          select: {
            id: true,
            ...PROJECT_REF,
            status: true,
            costPerBeneficiary: true,
            targetBeneficiaries: true,
            program: { select: { nameBn: true, nameEn: true } },
            fundSourcesProject: {
              select: { source: true, label: true },
              orderBy: { id: 'asc' },
              take: 1,
            },
          },
        }),
      budgetsWhere(viewer.scope, query),
    );
    const accounts = await budgetAccounts(
      this.prisma,
      result.rows.map((p) => p.id),
    );
    const rows = result.rows.map((p) => {
      const account = budgetFigures(accounts.get(p.id) ?? [], p);
      const fund = p.fundSourcesProject[0];
      return {
        id: p.id,
        ...projectRef(p),
        programName: { bn: p.program.nameBn, en: p.program.nameEn },
        status: p.status,
        fund: fund ? { source: fund.source, label: fund.label } : null,
        ...account,
      };
    });
    return { rows, meta: result.meta };
  }

  /** The sent claims of those projects, of one state when asked, by the day they were sent. */
  async claims(viewer: ProjectViewer, query: PageQuery & ClaimsFilter) {
    const result = await this.page(
      'claims',
      viewer,
      query,
      (w, take, o) =>
        this.prisma.expenseClaim.findMany({
          where: w,
          orderBy: o,
          take,
          select: { ...CLAIM, project: { select: PROJECT_REF } },
        }),
      claimsWhere(viewer.scope, query),
    );
    return {
      rows: result.rows.map((c) => ({ ...officeView(c), project: projectRef(c.project) })),
      meta: result.meta,
    };
  }

  /** The payments of those projects, of one type or method when asked, by the day paid. */
  async payments(viewer: ProjectViewer, query: PageQuery & PaymentsFilter) {
    const result = await this.page(
      'payments',
      viewer,
      query,
      (w, take, o) =>
        this.prisma.payment.findMany({
          where: w,
          orderBy: o,
          take,
          select: { ...PAYMENT, project: { select: PROJECT_REF } },
        }),
      paymentsWhere(viewer.scope, query),
    );
    return {
      rows: result.rows.map((p) => ({ ...paymentView(p), project: projectRef(p.project) })),
      meta: result.meta,
    };
  }

  /** The vouchers of those projects, of one state when asked, by the day submitted. */
  async vouchers(viewer: ProjectViewer, query: PageQuery & VouchersFilter) {
    const result = await this.page(
      'vouchers',
      viewer,
      query,
      (w, take, o) =>
        this.prisma.voucher.findMany({
          where: w,
          orderBy: o,
          take,
          select: { ...VOUCHER, project: { select: PROJECT_REF } },
        }),
      vouchersWhere(viewer.scope, query),
    );
    return {
      rows: result.rows.map((v) => ({ ...voucherView(v), project: projectRef(v.project) })),
      meta: result.meta,
    };
  }

  /** One keyset page, newest first, its cursor bound to the reader, the list and its filters. */
  private async page<W, R extends { id: string }>(
    list: string,
    viewer: ProjectViewer,
    query: PageQuery,
    read: (where: W, take: number, order: ReturnType<typeof orderBy>) => Promise<R[]>,
    where: W,
  ) {
    const { cursor: raw, limit, ...filters } = query;
    const binding = `finance.${list}|${viewer.principal.userId}|${JSON.stringify(filters)}`;
    const cursor = raw ? decodeCursor(this.env.CURSOR_SECRET, binding, raw) : undefined;
    const direction = cursor?.d ?? 'next';
    const fetched = await read(
      (cursor ? { AND: [where, keysetWhere(SORT, cursor)] } : where) as W,
      limit + 1,
      orderBy(SORT, direction),
    );
    return buildPage(fetched, {
      limit,
      sort: SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
  }
}

type BucketSum = { bucket: string; amount: string };

/** The ledger sums of some projects by bucket, in one read. */
export async function budgetAccounts(
  prisma: PrismaService,
  ids: readonly string[],
): Promise<Map<string, BucketSum[]>> {
  const sums = ids.length
    ? await prisma.budgetLedger.groupBy({
        by: ['projectId', 'bucket'],
        where: { projectId: { in: [...ids] } },
        _sum: { amount: true },
      })
    : [];
  const byProject = new Map<string, BucketSum[]>();
  for (const s of sums)
    byProject.set(s.projectId, [
      ...(byProject.get(s.projectId) ?? []),
      { bucket: s.bucket, amount: s._sum.amount?.toFixed(2) ?? '0.00' },
    ]);
  return byProject;
}

/**
 * A project's budget figures from its ledger sums: the planned budget, the buckets spent on the
 * beneficiaries and what is left, and the volunteers' operational expenses as their own two
 * figures, never added to the others.
 */
export function budgetFigures(
  sums: readonly BucketSum[],
  project: {
    costPerBeneficiary: { toFixed: (n: number) => string } | null;
    targetBeneficiaries: number | null;
  },
) {
  const account = accountOf(sums);
  const planned = plannedBudgetPaisa(
    project.costPerBeneficiary?.toFixed(2) ?? null,
    project.targetBeneficiaries,
  );
  return {
    planned: planned === null ? null : fromPaisa(planned),
    allocated: fromPaisa(account.allocated),
    approved: fromPaisa(account.approved),
    spent: fromPaisa(account.spent),
    remaining: fromPaisa(account.remaining),
    expenseClaimed: fromPaisa(account.expense_claimed),
    expensePaid: fromPaisa(account.expense_paid),
  };
}
