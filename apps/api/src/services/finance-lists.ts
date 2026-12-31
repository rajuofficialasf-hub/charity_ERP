import { CLAIM_STATES, PAYMENT_TYPES } from '@css/shared/expenses';
import type { FinanceList } from '@css/shared/exports';
import {
  accountOf,
  fromPaisa,
  fundTotals,
  PROJECT_STATUSES,
  plannedBudgetPaisa,
  type UsedBucket,
  usedBucketOf,
} from '@css/shared/projects';
import { z } from 'zod';
import { applicationWhere, projectWhere, type Scope } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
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
import { CLAIM, type ExpenseClaimsService, officeView } from './expense-claims.js';
import { PAYMENT, paymentView } from './payments.js';
import { usedBucketsOf } from './project-account.js';
import type { ProjectViewer } from './projects.js';
import { VOUCHER, voucherView } from './vouchers.js';

const SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'desc' }]);

const listFilter = z.object({
  programId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** The filters of the money by fund source: a program and a year of the projects. */
export const FUND_SOURCES_FILTER = z.object({
  programId: z.uuid().optional(),
  year: z.coerce.number().int().min(2000).max(2999).optional(),
});
export type FundSourcesFilter = z.infer<typeof FUND_SOURCES_FILTER>;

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
  fund_sources: FUND_SOURCES_FILTER,
} as const satisfies Record<FinanceList, z.ZodType>;

/** The filters every finance list takes: a program, a project and a date range. */
export type FinanceFilter = z.infer<typeof listFilter>;
export type BudgetsFilter = z.infer<typeof FINANCE_FILTERS.budgets>;
export type ClaimsFilter = z.infer<typeof FINANCE_FILTERS.expense_claims>;
export type PaymentsFilter = z.infer<typeof FINANCE_FILTERS.payments>;
export type VouchersFilter = z.infer<typeof FINANCE_FILTERS.vouchers>;

const PROJECT_REF = { code: true, year: true, nameBn: true, nameEn: true } as const;

/** A project's one fund, its kind and the donor's name, as the money lists read it. */
export const PROJECT_FUND = {
  select: { source: true, label: true },
  orderBy: { id: 'asc' },
  take: 1,
} satisfies Prisma.Project$fundSourcesProjectArgs;
const projectRef = (p: { code: string; year: number; nameBn: string; nameEn: string }) => ({
  code: p.code,
  year: p.year,
  name: { bn: p.nameBn, en: p.nameEn },
});

/**
 * The projects a reader reaches whole: every project for a global reader, otherwise those of the
 * reader's programs and the projects granted whole. An official whose reach is an area reads on
 * the screens what each of those projects shows them (`AreaReach`); a money export reads the
 * whole projects only.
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

/** The finance filters' program and project, as conditions on a project. */
const filtered = (filter: FinanceFilter): Prisma.ProjectWhereInput[] => [
  ...(filter.programId ? [{ programId: filter.programId }] : []),
  ...(filter.projectId ? [{ id: filter.projectId }] : []),
];

/** The projects of the finance filters inside the reader's whole projects. */
function projectsOf(scope: Scope, filter: FinanceFilter): Prisma.ProjectWhereInput {
  return { AND: [wholeProjects(scope), ...filtered(filter)] };
}

/**
 * What an official reaches of the projects they reach by area only (the screens' lists; an export
 * reads the whole projects alone): those projects, whose budget is shown whole as on each
 * project's account, the sent claims of the volunteers of their areas on them, and the applications
 * of their scope, whose payments and vouchers they read beside those claims' payments.
 */
export interface AreaReach {
  projectIds: string[];
  claims: Prisma.ExpenseClaimWhereInput;
  applications: Prisma.ApplicationWhereInput;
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
export function budgetsWhere(
  scope: Scope,
  filter: BudgetsFilter,
  areas: AreaReach | null = null,
): Prisma.ProjectWhereInput {
  return {
    AND: [
      { OR: [projectsOf(scope, filter), ...(areas ? [{ id: { in: areas.projectIds } }] : [])] },
      ...(filter.status ? [{ status: filter.status }] : []),
    ],
  };
}

/** The projects of the money by fund source: those reached whole that have a fund, of a year. */
export function fundSourcesWhere(
  scope: Scope,
  filter: FundSourcesFilter,
): Prisma.ProjectWhereInput {
  return {
    AND: [
      projectsOf(scope, filter),
      ...(filter.year ? [{ year: filter.year }] : []),
      { fundSourcesProject: { some: {} } },
    ],
  };
}

/** The sent claims of those projects, of one state when asked, by the day they were sent. */
export function claimsWhere(
  scope: Scope,
  filter: ClaimsFilter,
  areas: AreaReach | null = null,
): Prisma.ExpenseClaimWhereInput {
  const sent = parseRange(filter.from, filter.to);
  return {
    OR: [{ project: projectsOf(scope, filter) }, ...(areas ? [areas.claims] : [])],
    status: filter.status ?? { not: 'draft' },
    ...(sent ? { submittedAt: sent } : {}),
  };
}

/** The payments of those projects, of one type or method when asked, by the day paid. */
export function paymentsWhere(
  scope: Scope,
  filter: PaymentsFilter,
  areas: AreaReach | null = null,
): Prisma.PaymentWhereInput {
  const paid = dayRange(filter);
  // an empty relation filter (a wide scope's) would read as no condition, so each branch names its
  // own link too
  const ofAreas: Prisma.PaymentWhereInput[] = areas
    ? [
        {
          projectId: { in: areas.projectIds },
          OR: [
            { expenseClaimId: { not: null }, expenseClaim: areas.claims },
            { applicationId: { not: null }, application: areas.applications },
          ],
        },
      ]
    : [];
  return {
    OR: [{ project: projectsOf(scope, filter) }, ...ofAreas],
    ...(filter.type ? { type: filter.type } : {}),
    ...(filter.methodCode ? { methodCode: filter.methodCode } : {}),
    ...(paid ? { paidOn: paid } : {}),
  };
}

/** The vouchers of those projects, of one state when asked, by the day submitted. */
export function vouchersWhere(
  scope: Scope,
  filter: VouchersFilter,
  areas: AreaReach | null = null,
): Prisma.VoucherWhereInput {
  const submitted = parseRange(filter.from, filter.to);
  const ofAreas: Prisma.VoucherWhereInput[] = areas
    ? [
        {
          projectId: { in: areas.projectIds },
          applicationId: { not: null },
          application: areas.applications,
        },
      ]
    : [];
  return {
    OR: [{ project: projectsOf(scope, filter) }, ...ofAreas],
    ...(filter.status ? { status: filter.status } : {}),
    ...(submitted ? { createdAt: submitted } : {}),
  };
}

/**
 * The Finance Team's lists (docs/BUSINESS_RULES.md, the finance viewer): every project's budget,
 * the volunteers' claims, the payments and the vouchers across the projects the reader reaches
 * whole, and for an official of an area what each project they reach by area shows them, newest
 * first, with the filters of each. They only read.
 */
export class FinanceListsService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly expenseClaims: ExpenseClaimsService,
  ) {}

  /** The projects the reader reaches by area only, inside the filters; none for a wider reach. */
  private async areaProjects(viewer: ProjectViewer, filter: FinanceFilter): Promise<string[]> {
    const i = viewer.scope.instances;
    if (i.global || viewer.principal.kind === 'volunteer') return [];
    const projects = await this.prisma.project.findMany({
      where: {
        AND: [
          projectWhere(viewer.scope),
          { programId: { notIn: i.programIds }, id: { notIn: i.projectIds } },
          ...filtered(filter),
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return projects.map((p) => p.id);
  }

  /** The projects of an official's areas for the budgets, which need no claims or applications. */
  private async budgetAreas(
    viewer: ProjectViewer,
    filter: FinanceFilter,
  ): Promise<AreaReach | null> {
    const projectIds = await this.areaProjects(viewer, filter);
    return projectIds.length ? { projectIds, claims: {}, applications: {} } : null;
  }

  /** What the reader reaches of the projects of their areas, as each project's own lists show it. */
  private async areaReach(viewer: ProjectViewer, filter: FinanceFilter): Promise<AreaReach | null> {
    const projectIds = await this.areaProjects(viewer, filter);
    if (!projectIds.length) return null;
    const claims = await Promise.all(
      projectIds.map((id) => this.expenseClaims.officeWhere(viewer, id)),
    );
    // the route's scope is of projects; the applications are filtered by the same permission's
    const applications = await this.access.scopeFor(
      viewer.principal,
      await this.access.load(viewer.principal.userId),
      viewer.scope.permission,
      'application',
    );
    return { projectIds, claims: { OR: claims }, applications: applicationWhere(applications) };
  }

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
            fundSourcesProject: PROJECT_FUND,
          },
        }),
      budgetsWhere(viewer.scope, query, await this.budgetAreas(viewer, query)),
    );
    const accounts = await budgetAccounts(
      this.prisma,
      result.rows.map((p) => p.id),
    );
    const rows = result.rows.map((p) => {
      const account = budgetFigures(accounts.get(p.id), p);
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

  /**
   * The money of the projects the reader reaches whole, summed by their fund: one row per kind of
   * fund and per named donor, a project without a fund left out. A reader who reaches projects by
   * area only reads none, since the funds are read at the level of a program. Not paged: one row
   * per fund.
   */
  async fundSources(viewer: ProjectViewer, filter: FundSourcesFilter) {
    return fundTotalRows(this.prisma, fundSourcesWhere(viewer.scope, filter));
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
      claimsWhere(viewer.scope, query, await this.areaReach(viewer, query)),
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
      paymentsWhere(viewer.scope, query, await this.areaReach(viewer, query)),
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
      vouchersWhere(viewer.scope, query, await this.areaReach(viewer, query)),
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

/** A project's ledger sums by bucket, with the bucket its workflow's template counts as used. */
export interface ProjectLedger {
  sums: BucketSum[];
  usedBucket: UsedBucket;
}

/** The ledger sums of some projects by bucket and the bucket each counts as used, in two reads. */
export async function budgetAccounts(
  prisma: PrismaService,
  ids: readonly string[],
): Promise<Map<string, ProjectLedger>> {
  const [sums, used] = ids.length
    ? await Promise.all([
        prisma.budgetLedger.groupBy({
          by: ['projectId', 'bucket'],
          where: { projectId: { in: [...ids] } },
          _sum: { amount: true },
        }),
        usedBucketsOf(prisma, ids),
      ])
    : [[], new Map<string, UsedBucket>()];
  const byProject = new Map<string, ProjectLedger>(
    ids.map((id) => [id, { sums: [], usedBucket: used.get(id) ?? usedBucketOf(undefined) }]),
  );
  for (const s of sums)
    byProject
      .get(s.projectId)
      ?.sums.push({ bucket: s.bucket, amount: s._sum.amount?.toFixed(2) ?? '0.00' });
  return byProject;
}

/**
 * The money of the projects a filter selects, summed by their fund (`fundTotals`), as amounts of
 * text: the list's rows and the export's.
 */
export async function fundTotalRows(prisma: PrismaService, where: Prisma.ProjectWhereInput) {
  const projects = await prisma.project.findMany({
    where,
    select: {
      id: true,
      costPerBeneficiary: true,
      targetBeneficiaries: true,
      fundSourcesProject: PROJECT_FUND,
    },
  });
  const ledgers = await budgetAccounts(
    prisma,
    projects.map((p) => p.id),
  );
  return fundTotals(
    projects.flatMap((p) => {
      const fund = p.fundSourcesProject[0];
      return fund
        ? [{ source: fund.source, label: fund.label, ...projectMoney(ledgers.get(p.id), p) }]
        : [];
    }),
  ).map((t) => ({
    source: t.source,
    label: t.label,
    projects: t.projects,
    planned: fromPaisa(t.planned),
    allocated: fromPaisa(t.allocated),
    used: fromPaisa(t.used),
    remaining: fromPaisa(t.remaining),
    advance: fromPaisa(t.advance),
    expenseClaimed: fromPaisa(t.expenseClaimed),
    expensePaid: fromPaisa(t.expensePaid),
  }));
}

/** The fields of a project its planned budget is read from. */
interface PlannedProject {
  costPerBeneficiary: { toFixed: (n: number) => string } | null;
  targetBeneficiaries: number | null;
}

/** A project's planned budget and its account, in paisa, from its ledger sums. */
function projectMoney(ledger: ProjectLedger | undefined, project: PlannedProject) {
  return {
    planned: plannedBudgetPaisa(
      project.costPerBeneficiary?.toFixed(2) ?? null,
      project.targetBeneficiaries,
    ),
    account: accountOf(ledger?.sums ?? [], ledger?.usedBucket ?? usedBucketOf(undefined)),
  };
}

/**
 * A project's budget figures from its ledger sums: the planned budget, the buckets spent on the
 * beneficiaries, what the project has used by its workflow's template and what is left, and the
 * volunteers' operational expenses as their own two figures, never added to the others.
 */
export function budgetFigures(ledger: ProjectLedger | undefined, project: PlannedProject) {
  const { planned, account } = projectMoney(ledger, project);
  return {
    planned: planned === null ? null : fromPaisa(planned),
    allocated: fromPaisa(account.allocated),
    approved: fromPaisa(account.approved),
    spent: fromPaisa(account.spent),
    used: fromPaisa(account.used),
    remaining: fromPaisa(account.remaining),
    expenseClaimed: fromPaisa(account.expense_claimed),
    expensePaid: fromPaisa(account.expense_paid),
  };
}
