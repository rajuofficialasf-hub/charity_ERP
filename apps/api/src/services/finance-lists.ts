import { accountOf, fromPaisa, plannedBudgetPaisa } from '@css/shared/projects';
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

/** The filters every finance list takes: a program, a project and a date range. */
export interface FinanceFilter {
  programId?: string;
  projectId?: string;
  from?: string;
  to?: string;
}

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
function projectsOf(viewer: ProjectViewer, filter: FinanceFilter): Prisma.ProjectWhereInput {
  return {
    AND: [
      wholeProjects(viewer.scope),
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
  async projects(viewer: ProjectViewer, query: PageQuery & FinanceFilter & { status?: string }) {
    const where: Prisma.ProjectWhereInput = {
      AND: [projectsOf(viewer, query), ...(query.status ? [{ status: query.status }] : [])],
    };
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
      where,
    );
    const ids = result.rows.map((p) => p.id);
    const sums = ids.length
      ? await this.prisma.budgetLedger.groupBy({
          by: ['projectId', 'bucket'],
          where: { projectId: { in: ids } },
          _sum: { amount: true },
        })
      : [];
    const rows = result.rows.map((p) => {
      const account = accountOf(
        sums
          .filter((s) => s.projectId === p.id)
          .map((s) => ({ bucket: s.bucket, amount: s._sum.amount?.toFixed(2) ?? '0.00' })),
      );
      const cost = p.costPerBeneficiary?.toFixed(2) ?? null;
      const planned = plannedBudgetPaisa(cost, p.targetBeneficiaries);
      const fund = p.fundSourcesProject[0];
      return {
        id: p.id,
        ...projectRef(p),
        programName: { bn: p.program.nameBn, en: p.program.nameEn },
        status: p.status,
        fund: fund ? { source: fund.source, label: fund.label } : null,
        planned: planned === null ? null : fromPaisa(planned),
        allocated: fromPaisa(account.allocated),
        approved: fromPaisa(account.approved),
        spent: fromPaisa(account.spent),
        remaining: fromPaisa(account.remaining),
        expenseClaimed: fromPaisa(account.expense_claimed),
        expensePaid: fromPaisa(account.expense_paid),
      };
    });
    return { rows, meta: result.meta };
  }

  /** The sent claims of those projects, of one state when asked, by the day they were sent. */
  async claims(viewer: ProjectViewer, query: PageQuery & FinanceFilter & { status?: string }) {
    const sent = parseRange(query.from, query.to);
    const where: Prisma.ExpenseClaimWhereInput = {
      project: projectsOf(viewer, query),
      status: query.status ?? { not: 'draft' },
      ...(sent ? { submittedAt: sent } : {}),
    };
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
      where,
    );
    return {
      rows: result.rows.map((c) => ({ ...officeView(c), project: projectRef(c.project) })),
      meta: result.meta,
    };
  }

  /** The payments of those projects, of one type or method when asked, by the day paid. */
  async payments(
    viewer: ProjectViewer,
    query: PageQuery & FinanceFilter & { type?: string; methodCode?: string },
  ) {
    const paid = dayRange(query);
    const where: Prisma.PaymentWhereInput = {
      project: projectsOf(viewer, query),
      ...(query.type ? { type: query.type } : {}),
      ...(query.methodCode ? { methodCode: query.methodCode } : {}),
      ...(paid ? { paidOn: paid } : {}),
    };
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
      where,
    );
    return {
      rows: result.rows.map((p) => ({ ...paymentView(p), project: projectRef(p.project) })),
      meta: result.meta,
    };
  }

  /** The vouchers of those projects, of one state when asked, by the day submitted. */
  async vouchers(viewer: ProjectViewer, query: PageQuery & FinanceFilter & { status?: string }) {
    const submitted = parseRange(query.from, query.to);
    const where: Prisma.VoucherWhereInput = {
      project: projectsOf(viewer, query),
      ...(query.status ? { status: query.status } : {}),
      ...(submitted ? { createdAt: submitted } : {}),
    };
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
      where,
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
