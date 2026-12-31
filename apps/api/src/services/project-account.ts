import { ADVANCE_VOUCHER_WORKFLOW, returnedMoney } from '@css/shared/expenses';
import {
  accountOf,
  budgetExceededBy,
  fromPaisa,
  LEDGER_BUCKETS,
  type LedgerBucket,
  plannedBudgetPaisa,
  type UsedBucket,
  usedBucketOf,
} from '@css/shared/projects';
import { applicationWhere, projectWhere } from '../access/scope.js';
import type { AccessService } from '../access/service.js';
import type { Env } from '../config/env.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import { LIVE_RETURN, returnsOutstanding } from './advance-returns.js';
import type { ProjectViewer } from './projects.js';

/** The applications of the money paid ahead, newest first. */
const APPLICATION_SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'desc' }]);

/** The buckets the money paid ahead moves through. */
const PAID_AHEAD_BUCKETS = [
  'advance',
  'voucher_submitted',
  'voucher_verified',
  'actual_expense',
  'returned',
] as const satisfies readonly LedgerBucket[];
type PaidAheadBucket = (typeof PAID_AHEAD_BUCKETS)[number];

/** The money paid ahead as the account names it, each amount read from its bucket. */
const paidAheadMoney = (of: (bucket: PaidAheadBucket) => string) => ({
  advances: of('advance'),
  vouchersSubmitted: of('voucher_submitted'),
  vouchersVerified: of('voucher_verified'),
  actualExpense: of('actual_expense'),
  returned: of('returned'),
});

/**
 * Newest row first, by when it was written: the opening rows of the data migration carry random
 * ids, so the id only breaks a tie between the rows of one transaction.
 */
const SORT = parseSort(undefined, ['createdAt', 'id'], [{ field: 'createdAt', direction: 'desc' }]);

/** The claims whose verified total the account shows: verified, and paid after it. */
const VERIFIED_CLAIMS = ['verified', 'paid'];

const ROW = {
  id: true,
  applicationId: true,
  bucket: true,
  amount: true,
  referenceType: true,
  referenceId: true,
  reversesId: true,
  note: true,
  createdAt: true,
  createdByRef: { select: { displayName: true } },
} satisfies Prisma.BudgetLedgerSelect;
type Row = Prisma.BudgetLedgerGetPayload<{ select: typeof ROW }>;

const rowView = (r: Row) => ({
  id: r.id,
  applicationId: r.applicationId,
  bucket: r.bucket,
  amount: r.amount.toFixed(2),
  referenceType: r.referenceType,
  referenceId: r.referenceId,
  reversesId: r.reversesId,
  note: r.note,
  createdAt: r.createdAt.toISOString(),
  createdByName: r.createdByRef?.displayName ?? null,
});
export type LedgerRowView = ReturnType<typeof rowView>;

/** The money paid ahead of one application, as the account and the volunteer's phone show it. */
export type PaidAheadOf = ReturnType<typeof paidAheadMoney> & {
  received: string;
  outstanding: string;
};

/**
 * The money paid ahead of each of these applications, read from their ledger buckets, with what of
 * the returned money came back (the records not cancelled) and what is still out; every
 * application named gets an entry, zero where nothing moved. It checks no reach of its own: the
 * caller passes only applications it has already read inside the reader's scope.
 */
export async function paidAheadOf(
  db: PrismaService,
  ids: readonly string[],
): Promise<Map<string, PaidAheadOf>> {
  const [sums, back] = ids.length
    ? await Promise.all([
        db.budgetLedger.groupBy({
          by: ['applicationId', 'bucket'],
          where: { applicationId: { in: [...ids] }, bucket: { in: [...PAID_AHEAD_BUCKETS] } },
          _sum: { amount: true },
        }),
        db.payment.findMany({
          where: { applicationId: { in: [...ids] }, ...LIVE_RETURN },
          select: { applicationId: true, amount: true },
        }),
      ])
    : [[], []];
  return new Map(
    ids.map((id) => {
      const money = paidAheadMoney((bucket) =>
        decimal(sums.find((s) => s.applicationId === id && s.bucket === bucket)?._sum.amount),
      );
      const came = back.filter((p) => p.applicationId === id).map((p) => p.amount.toFixed(2));
      return [id, { ...money, ...returnedMoney(money.returned, came) }];
    }),
  );
}

/**
 * The bucket each project's workflow template counts as used (its `money` field), read from the
 * definition the project was made from, as the view `project_budget_summary` reads it.
 */
export async function usedBucketsOf(
  db: Pick<Tx, '$queryRaw'>,
  projectIds: readonly string[],
): Promise<Map<string, UsedBucket>> {
  if (!projectIds.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; money: unknown }[]>`
    SELECT p.id, w.definition->'money' AS money
      FROM projects p
      JOIN workflow_definitions w ON w.id = p.workflow_definition_id
     WHERE p.id = ANY(ARRAY[${Prisma.join([...projectIds])}]::uuid[])`;
  return new Map(rows.map((r) => [r.id, usedBucketOf(r.money)]));
}

/** The bucket one project's workflow template counts as used. */
export async function usedBucketOfProject(
  db: Pick<Tx, '$queryRaw'>,
  projectId: string,
): Promise<UsedBucket> {
  return (await usedBucketsOf(db, [projectId])).get(projectId) ?? usedBucketOf(undefined);
}

const decimal = (value: { toFixed(digits: number): string } | null | undefined) =>
  value ? value.toFixed(2) : '0.00';

/**
 * A project's account read from its budget ledger (docs/BUSINESS_RULES.md, the budget): the planned
 * budget, what was spent and what is left, the money for the beneficiaries and the volunteers'
 * operational expenses as two lines never added together, every bucket and the project's one fund.
 * Both reads answer a project the caller reaches, and the account is the whole project's. Where
 * the work is paid ahead the account also carries that money in total, with what of the returned
 * money came back and what is still out, and a list of it per application inside the caller's
 * reach.
 */
export class ProjectAccountService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async account(viewer: ProjectViewer, projectId: string) {
    const project = await this.reachable(viewer, projectId, {
      id: true,
      costPerBeneficiary: true,
      targetBeneficiaries: true,
      workflowDefinition: { select: { key: true } },
      fundSourcesProject: {
        select: { id: true, source: true, label: true, amount: true },
        orderBy: { id: 'asc' },
        take: 1,
      },
    });
    const [sums, verified, usedBucket] = await Promise.all([
      this.prisma.budgetLedger.groupBy({
        by: ['bucket'],
        where: { projectId },
        _sum: { amount: true },
      }),
      this.prisma.expenseClaim.aggregate({
        where: { projectId, status: { in: VERIFIED_CLAIMS } },
        _sum: { verifiedTotal: true },
      }),
      usedBucketOfProject(this.prisma, projectId),
    ]);
    const account = accountOf(
      sums.map((s) => ({ bucket: s.bucket, amount: decimal(s._sum.amount) })),
      usedBucket,
    );
    const cost = project.costPerBeneficiary?.toFixed(2) ?? null;
    const planned = plannedBudgetPaisa(cost, project.targetBeneficiaries);
    const fund = project.fundSourcesProject[0];
    return {
      projectId: project.id,
      planned: planned === null ? null : fromPaisa(planned),
      // the bucket the workflow's template counts as used, so a screen names the figure rightly
      usedBucket,
      used: fromPaisa(account.used),
      remaining: fromPaisa(account.remaining),
      remainingAfterApproved: fromPaisa(account.remainingAfterApproved),
      // how far the approvals or the money used passed the allocation: a mark, never a refusal
      exceededBy: fromPaisa(budgetExceededBy(account)),
      beneficiaryCost: {
        costPerBeneficiary: cost,
        targetBeneficiaries: project.targetBeneficiaries,
        approved: fromPaisa(account.approved),
        spent: fromPaisa(account.spent),
      },
      operationalExpenses: {
        claimed: fromPaisa(account.expense_claimed),
        verified: decimal(verified._sum.verifiedTotal),
        paid: fromPaisa(account.expense_paid),
      },
      buckets: Object.fromEntries(LEDGER_BUCKETS.map((b) => [b, fromPaisa(account[b])])),
      paidAhead:
        project.workflowDefinition.key === ADVANCE_VOUCHER_WORKFLOW
          ? await this.paidAheadTotals(projectId, (bucket) =>
              decimal(sums.find((s) => s.bucket === bucket)?._sum.amount),
            )
          : null,
      fund: fund
        ? { id: fund.id, source: fund.source, label: fund.label, amount: fund.amount.toFixed(2) }
        : null,
    };
  }

  /** The money paid ahead across the session: the buckets it moved through, and what came back. */
  private async paidAheadTotals(projectId: string, of: (bucket: PaidAheadBucket) => string) {
    const [back, out] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { projectId, ...LIVE_RETURN },
        _sum: { amount: true },
      }),
      returnsOutstanding(this.prisma, projectId),
    ]);
    return {
      ...paidAheadMoney(of),
      received: decimal(back._sum.amount),
      // per application, so money recorded above what one of them returns hides no other's
      outstanding: out.amount,
      applicationsOutstanding: out.applications,
    };
  }

  /**
   * The money paid ahead per application of a project the caller reaches, newest first: every
   * application an advance was sent for, inside the caller's own reach of the applications.
   */
  async paidAhead(viewer: ProjectViewer, projectId: string, query: PageQuery) {
    await this.reachable(viewer, projectId, { id: true });
    const applications = await this.access.scopeFor(
      viewer.principal,
      await this.access.load(viewer.principal.userId),
      viewer.scope.permission,
      'application',
    );
    const where: Prisma.ApplicationWhereInput = {
      AND: [
        applicationWhere(applications),
        { projectId, paymentsApplication: { some: { type: 'advance' } } },
      ],
    };
    const binding = `projects.paid-ahead|${viewer.principal.userId}|${projectId}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const fetched = await this.prisma.application.findMany({
      where: cursor ? { AND: [where, keysetWhere(APPLICATION_SORT, cursor)] } : where,
      orderBy: orderBy(APPLICATION_SORT, direction),
      take: query.limit + 1,
      select: { id: true, appNo: true, status: true, outcome: true },
    });
    const result = buildPage(fetched, {
      limit: query.limit,
      sort: APPLICATION_SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
    const money = await paidAheadOf(
      this.prisma,
      result.rows.map((r) => r.id),
    );
    const rows = result.rows.map((r) => ({
      applicationId: r.id,
      appNo: r.appNo,
      status: r.status,
      outcome: r.outcome,
      ...money.get(r.id)!,
    }));
    return { rows, meta: result.meta };
  }

  /** The ledger rows of a project the caller reaches, newest first, with who wrote each. */
  async ledger(viewer: ProjectViewer, projectId: string, query: PageQuery) {
    await this.reachable(viewer, projectId, { id: true });
    const where: Prisma.BudgetLedgerWhereInput = { projectId };
    const binding = `projects.ledger|${viewer.principal.userId}|${projectId}`;
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const fetched = await this.prisma.budgetLedger.findMany({
      where: cursor ? { AND: [where, keysetWhere(SORT, cursor)] } : where,
      orderBy: orderBy(SORT, direction),
      take: query.limit + 1,
      select: ROW,
    });
    const result = buildPage(fetched, {
      limit: query.limit,
      sort: SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
    return { rows: result.rows.map(rowView), meta: result.meta };
  }

  /** The project, when the route's scope reaches it; otherwise it does not exist for the caller. */
  private async reachable<S extends Prisma.ProjectSelect>(
    viewer: ProjectViewer,
    projectId: string,
    select: S,
  ): Promise<Prisma.ProjectGetPayload<{ select: S }>> {
    const project = await this.prisma.project.findFirst({
      where: { AND: [projectWhere(viewer.scope), { id: projectId }] },
      select,
    });
    if (!project) throw new ApiError('permission.not_found', 404);
    return project;
  }
}
