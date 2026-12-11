import {
  accountOf,
  budgetExceededBy,
  fromPaisa,
  LEDGER_BUCKETS,
  plannedBudgetPaisa,
} from '@css/shared/projects';
import { projectWhere } from '../access/scope.js';
import type { Env } from '../config/env.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ProjectViewer } from './projects.js';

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

const decimal = (value: { toFixed(digits: number): string } | null | undefined) =>
  value ? value.toFixed(2) : '0.00';

/**
 * A project's account read from its budget ledger (docs/BUSINESS_RULES.md, the budget): the planned
 * budget, what was spent and what is left, the money for the beneficiaries and the volunteers'
 * operational expenses as two lines never added together, every bucket and the project's one fund.
 * Both reads answer a project the caller reaches, and the account is the whole project's.
 */
export class ProjectAccountService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  async account(viewer: ProjectViewer, projectId: string) {
    const project = await this.reachable(viewer, projectId, {
      id: true,
      costPerBeneficiary: true,
      targetBeneficiaries: true,
      fundSourcesProject: {
        select: { id: true, source: true, label: true, amount: true },
        orderBy: { id: 'asc' },
        take: 1,
      },
    });
    const [sums, verified] = await Promise.all([
      this.prisma.budgetLedger.groupBy({
        by: ['bucket'],
        where: { projectId },
        _sum: { amount: true },
      }),
      this.prisma.expenseClaim.aggregate({
        where: { projectId, status: { in: VERIFIED_CLAIMS } },
        _sum: { verifiedTotal: true },
      }),
    ]);
    const account = accountOf(
      sums.map((s) => ({ bucket: s.bucket, amount: decimal(s._sum.amount) })),
    );
    const cost = project.costPerBeneficiary?.toFixed(2) ?? null;
    const planned = plannedBudgetPaisa(cost, project.targetBeneficiaries);
    const fund = project.fundSourcesProject[0];
    return {
      projectId: project.id,
      planned: planned === null ? null : fromPaisa(planned),
      used: fromPaisa(account.spent),
      remaining: fromPaisa(account.remaining),
      remainingAfterApproved: fromPaisa(account.remainingAfterApproved),
      // how far the approvals or the money spent passed the allocation: a mark, never a refusal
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
      fund: fund
        ? { id: fund.id, source: fund.source, label: fund.label, amount: fund.amount.toFixed(2) }
        : null,
    };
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
