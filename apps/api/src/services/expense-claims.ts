import { uuidv7 } from '@css/shared';
import {
  type ClaimCreate,
  type ClaimDecisionBody,
  type ClaimItem,
  claimEditable,
  claimSendable,
  decidedState,
  isClaimState,
  verifiedTotal,
} from '@css/shared/expenses';
import { fromPaisa, projectExpenseCategories, toPaisa } from '@css/shared/projects';
import { WORKING_ASSIGNMENT } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Principal } from '../auth/principal.js';
import type { Env } from '../config/env.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch, etagOf } from '../core/etag.js';
import {
  buildPage,
  decodeCursor,
  keysetWhere,
  orderBy,
  type PageQuery,
  parseSort,
} from '../core/pagination.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';
import type { ExpenseEvents } from '../notifications/expense-events.js';
import { syncClaimed } from './budget-ledger.js';
import { PAYMENT, type PaymentView, paymentView } from './payments.js';
import type { ProjectVolunteersService } from './project-volunteers.js';
import type { ProjectViewer, ProjectsService } from './projects.js';

/** Newest first, by id (UUID v7 follows the time of creation and pages without gaps). */
const SORT = parseSort(undefined, ['id'], [{ field: 'id', direction: 'desc' }]);

/** The admin's list of expense categories, and the component that ticks a project's share of it. */
const CATEGORY_LIST = 'expense_category_default';
const EXPENSES_COMPONENT = 'volunteer_expenses';

/**
 * The categories a project's claims may use, in the order of the admin's list: those its expenses
 * part ticked, else every active one; and whether that part is on, which offers the claims to a
 * volunteer's screen (the API does not refuse a claim on a project with the part off).
 */
export async function projectCategories(
  db: Tx,
  projectId: string,
): Promise<{ enabled: boolean; codes: string[] }> {
  const active = await db.referenceList.findMany({
    where: { listKey: CATEGORY_LIST, active: true },
    select: { code: true },
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
  });
  const component = await db.projectComponent.findUnique({
    where: { projectId_componentKey: { projectId, componentKey: EXPENSES_COMPONENT } },
    select: { enabled: true, settings: true },
  });
  return {
    enabled: component?.enabled ?? false,
    codes: projectExpenseCategories(
      component?.settings,
      active.map((c) => c.code),
    ),
  };
}

/** The states of a claim the office still owes an answer or a payment. */
const UNSETTLED = ['submitted', 'returned', 'verified'];

/**
 * The claims of a project not settled yet: sent, sent back, or verified and unpaid, oldest first,
 * each with its claimant, its amount (the verified total once verified) and its state. A draft
 * is the volunteer's own and settles nothing.
 */
export async function unsettledClaims(tx: Tx, projectId: string) {
  const claims = await tx.expenseClaim.findMany({
    where: { projectId, status: { in: UNSETTLED } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      status: true,
      total: true,
      verifiedTotal: true,
      volunteer: { select: { user: { select: { displayName: true } } } },
    },
  });
  return claims.map((c) => ({
    id: c.id,
    status: c.status,
    amount: (c.verifiedTotal ?? c.total).toFixed(2),
    volunteerName: c.volunteer.user.displayName,
  }));
}

export const CLAIM = {
  id: true,
  projectId: true,
  volunteerId: true,
  status: true,
  total: true,
  verifiedTotal: true,
  submittedAt: true,
  returnedReason: true,
  rejectedReason: true,
  decidedAt: true,
  createdAt: true,
  updatedAt: true,
  decidedByRef: { select: { displayName: true } },
  volunteer: {
    select: {
      userId: true,
      bankName: true,
      bankAccountName: true,
      bankAccountNumber: true,
      bankBranchName: true,
      bankRoutingNumber: true,
      user: { select: { displayName: true, mobile: true } },
    },
  },
  expenseItemsExpenseClaim: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      categoryCode: true,
      amount: true,
      description: true,
      voucherFileId: true,
      verifiedAmount: true,
      verifiedReason: true,
    },
  },
} satisfies Prisma.ExpenseClaimSelect;
type ClaimRow = Prisma.ExpenseClaimGetPayload<{ select: typeof CLAIM }>;

const money = (d: { toFixed: (n: number) => string }) => d.toFixed(2);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** A claim as its volunteer reads it, and as the office's list of a project shows it. */
function ownView(c: ClaimRow) {
  return {
    id: c.id,
    projectId: c.projectId,
    volunteerId: c.volunteerId,
    volunteerName: c.volunteer.user.displayName,
    status: c.status,
    total: money(c.total),
    verifiedTotal: c.verifiedTotal ? money(c.verifiedTotal) : null,
    items: c.expenseItemsExpenseClaim.map((i) => ({
      id: i.id,
      categoryCode: i.categoryCode,
      amount: money(i.amount),
      description: i.description,
      voucherFileId: i.voucherFileId,
      verifiedAmount: i.verifiedAmount ? money(i.verifiedAmount) : null,
      verifiedReason: i.verifiedReason,
    })),
    submittedAt: iso(c.submittedAt),
    returnedReason: c.returnedReason,
    rejectedReason: c.rejectedReason,
    decidedAt: iso(c.decidedAt),
    decidedByName: c.decidedByRef?.displayName ?? null,
    createdAt: c.createdAt.toISOString(),
    version: etagOf(c.updatedAt),
  };
}
export type ClaimView = ReturnType<typeof ownView>;

/** A claim as the office reads it: with the claimant's mobile and the bank details to pay. */
export function officeView(c: ClaimRow) {
  const v = c.volunteer;
  const bank =
    v.bankName || v.bankAccountNumber
      ? {
          bankName: v.bankName,
          accountName: v.bankAccountName,
          accountNumber: v.bankAccountNumber,
          branchName: v.bankBranchName,
          routingNumber: v.bankRoutingNumber,
        }
      : null;
  return { ...ownView(c), claimant: { mobile: v.user.mobile, bank } };
}
export type OfficeClaimView = ReturnType<typeof officeView>;

const invalid = (details: { path: string; code: string }[]) =>
  new ApiError('validation.failed', 422, undefined, details);

/**
 * A volunteer's expense claims on a project (docs/BUSINESS_RULES.md, the volunteer's expenses):
 * the volunteer fills a draft with items of the project's categories, each with a voucher photo or
 * a description, and sends it while at work on a running project; the officials of the
 * volunteer's area verify it (an item lowered with its reason), send it back for correction or
 * reject it, never their own claim. The Volunteer Expense Claimed bucket follows each step.
 */
export class ExpenseClaimsService {
  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly access: AccessService,
    private readonly projects: ProjectsService,
    private readonly projectVolunteers: ProjectVolunteersService,
    private readonly clock: Clock,
    private readonly events: ExpenseEvents,
  ) {}

  private async read(db: Tx, id: string): Promise<ClaimRow> {
    return db.expenseClaim.findUniqueOrThrow({ where: { id }, select: CLAIM });
  }

  // ---- the volunteer

  /** The caller's working assignment on a running project, which every own write waits for. */
  private async workingOn(db: Tx, principal: Principal, projectId: string) {
    const assignment = await db.projectVolunteer.findFirst({
      where: { ...WORKING_ASSIGNMENT, projectId, volunteer: { userId: principal.userId } },
      select: {
        volunteerId: true,
        regionLocationId: true,
        project: { select: { status: true } },
      },
    });
    if (!assignment) throw new ApiError('permission.not_found', 404);
    if (assignment.project.status !== 'active')
      throw new ApiError('workflow.guard.project_active', 409);
    return assignment;
  }

  /**
   * Checks the items against the project's categories and the claim's own vouchers (a voucher
   * photo uploaded onto this claim), and answers their total in paisa.
   */
  private async checkItems(
    db: Tx,
    projectId: string,
    claimId: string | null,
    items: readonly ClaimItem[],
  ): Promise<bigint> {
    const allowed = new Set((await projectCategories(db, projectId)).codes);
    const wanted = items.flatMap((i) => (i.voucherFileId ? [i.voucherFileId] : []));
    const linked = new Set(
      claimId && wanted.length
        ? (
            await db.fileLink.findMany({
              where: {
                entityType: 'expense_claim',
                entityId: claimId,
                fileId: { in: wanted },
                file: { kind: 'voucher' },
              },
              select: { fileId: true },
            })
          ).map((l) => l.fileId)
        : [],
    );
    const details: { path: string; code: string }[] = [];
    items.forEach((item, n) => {
      if (!allowed.has(item.categoryCode))
        details.push({ path: `items.${n}.categoryCode`, code: 'validation.category_unknown' });
      if (item.voucherFileId && !linked.has(item.voucherFileId))
        details.push({ path: `items.${n}.voucherFileId`, code: 'validation.voucher_unknown' });
    });
    if (details.length) throw invalid(details);
    return items.reduce((sum, i) => sum + toPaisa(i.amount), 0n);
  }

  private async writeItems(
    tx: Tx,
    claimId: string,
    items: readonly ClaimItem[],
    actor: string,
  ): Promise<void> {
    // the items of a draft or of a claim sent back are the claimant's working copy, replaced as a
    // whole; the audit entry keeps what they were
    await tx.expenseItem.deleteMany({ where: { expenseClaimId: claimId } });
    // each item's id a millisecond after the one before, so the items read back in their order
    const base = this.clock.now().getTime();
    if (items.length)
      await tx.expenseItem.createMany({
        data: items.map((i, n) => ({
          id: uuidv7(base + n),
          expenseClaimId: claimId,
          categoryCode: i.categoryCode,
          amount: i.amount,
          description: i.description ?? null,
          voucherFileId: i.voucherFileId ?? null,
          createdBy: actor,
          updatedBy: actor,
        })),
      });
  }

  /** A new draft on a project the caller works on, with its items when given. */
  async create(principal: Principal, projectId: string, body: ClaimCreate): Promise<ClaimView> {
    const actor = principal.userId;
    const id = await this.prisma.$transaction(async (tx) => {
      const assignment = await this.workingOn(tx, principal, projectId);
      const items = body.items ?? [];
      const total = await this.checkItems(tx, projectId, null, items);
      const claimId = uuidv7();
      await tx.expenseClaim.create({
        data: {
          id: claimId,
          projectId,
          volunteerId: assignment.volunteerId,
          total: fromPaisa(total),
          createdBy: actor,
          updatedBy: actor,
        },
      });
      await this.writeItems(tx, claimId, items, actor);
      await this.audit.record(tx, {
        action: 'expense.claim_created',
        entityType: 'expense_claim',
        entityId: claimId,
        new: { projectId, items, total: fromPaisa(total) },
      });
      return claimId;
    });
    return ownView(await this.read(this.prisma, id));
  }

  /** Locks the caller's own claim and answers it with its project's state; 404 for another's. */
  private async ownLocked(tx: Tx, principal: Principal, claimId: string) {
    await tx.$queryRaw`SELECT c.id FROM expense_claims c JOIN volunteers v ON v.id = c.volunteer_id
      WHERE c.id = ${claimId}::uuid AND v.user_id = ${principal.userId}::uuid FOR UPDATE OF c`;
    const claim = await tx.expenseClaim.findFirst({
      where: { id: claimId, volunteer: { userId: principal.userId } },
      select: {
        projectId: true,
        status: true,
        total: true,
        updatedAt: true,
        expenseItemsExpenseClaim: {
          orderBy: { id: 'asc' },
          select: { categoryCode: true, amount: true, description: true, voucherFileId: true },
        },
      },
    });
    if (!claim || !isClaimState(claim.status)) throw new ApiError('permission.not_found', 404);
    return { ...claim, state: claim.status };
  }

  /** Replaces the items of the caller's own draft or claim sent back, as read (If-Match). */
  async replaceItems(
    principal: Principal,
    claimId: string,
    ifMatch: string | undefined,
    items: readonly ClaimItem[],
  ): Promise<ClaimView> {
    const actor = principal.userId;
    await this.prisma.$transaction(async (tx) => {
      const claim = await this.ownLocked(tx, principal, claimId);
      assertIfMatch(ifMatch, claim.updatedAt);
      if (!claimEditable(claim.state)) throw new ApiError('expense_claim.not_editable', 409);
      await this.workingOn(tx, principal, claim.projectId);
      const total = await this.checkItems(tx, claim.projectId, claimId, items);
      await this.writeItems(tx, claimId, items, actor);
      await tx.expenseClaim.update({
        where: { id: claimId },
        data: { total: fromPaisa(total), updatedBy: actor },
      });
      await this.audit.record(tx, {
        action: 'expense.claim_updated',
        entityType: 'expense_claim',
        entityId: claimId,
        old: {
          items: claim.expenseItemsExpenseClaim.map((i) => ({ ...i, amount: money(i.amount) })),
          total: money(claim.total),
        },
        new: { items, total: fromPaisa(total) },
      });
    });
    return ownView(await this.read(this.prisma, claimId));
  }

  /** Sends the caller's own draft, or a claim sent back once corrected, to the office. */
  async submit(principal: Principal, claimId: string): Promise<ClaimView> {
    const actor = principal.userId;
    await this.prisma.$transaction(async (tx) => {
      const claim = await this.ownLocked(tx, principal, claimId);
      if (!claimSendable(claim.state)) throw new ApiError('expense_claim.not_editable', 409);
      const assignment = await this.workingOn(tx, principal, claim.projectId);
      if (!claim.expenseItemsExpenseClaim.length) throw new ApiError('expense_claim.empty', 409);
      await tx.expenseClaim.update({
        where: { id: claimId },
        // a claim sent again leaves its earlier decision to the audit log
        data: {
          status: 'submitted',
          submittedAt: this.clock.now(),
          returnedReason: null,
          decidedAt: null,
          decidedBy: null,
          updatedBy: actor,
        },
      });
      await syncClaimed(tx, claimId, actor);
      await this.audit.record(tx, {
        action: 'expense.claim_submitted',
        entityType: 'expense_claim',
        entityId: claimId,
        old: { status: claim.state },
        new: { status: 'submitted', total: money(claim.total) },
      });
      await this.events.claimSubmitted(
        tx,
        claimId,
        claim.projectId,
        assignment.regionLocationId,
        actor,
      );
    });
    return ownView(await this.read(this.prisma, claimId));
  }

  /** One of the caller's own claims. */
  async own(principal: Principal, claimId: string): Promise<ClaimView> {
    const claim = await this.prisma.expenseClaim.findFirst({
      where: { id: claimId, volunteer: { userId: principal.userId } },
      select: CLAIM,
    });
    if (!claim) throw new ApiError('permission.not_found', 404);
    return ownView(claim);
  }

  /** The caller's own claims, newest first, of one project or of all. */
  async ownList(principal: Principal, query: PageQuery & { projectId?: string }) {
    const where: Prisma.ExpenseClaimWhereInput = {
      volunteer: { userId: principal.userId },
      ...(query.projectId ? { projectId: query.projectId } : {}),
    };
    const binding = `me.expenseClaims|${principal.userId}|${query.projectId ?? ''}`;
    const result = await this.page(where, query, binding);
    return { rows: result.rows.map(ownView), meta: result.meta };
  }

  private async page(where: Prisma.ExpenseClaimWhereInput, query: PageQuery, binding: string) {
    const cursor = query.cursor
      ? decodeCursor(this.env.CURSOR_SECRET, binding, query.cursor)
      : undefined;
    const direction = cursor?.d ?? 'next';
    const fetched = await this.prisma.expenseClaim.findMany({
      where: cursor ? { AND: [where, keysetWhere(SORT, cursor)] } : where,
      orderBy: orderBy(SORT, direction),
      take: query.limit + 1,
      select: CLAIM,
    });
    return buildPage(fetched, {
      limit: query.limit,
      sort: SORT,
      direction,
      hadCursor: Boolean(cursor),
      secret: this.env.CURSOR_SECRET,
      binding,
    });
  }

  // ---- the office

  private refuse(viewer: ProjectViewer): never {
    this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
    throw new ApiError('permission.denied', 403);
  }

  /**
   * The sent claims the caller reaches on a project: those of the volunteers working in the
   * caller's areas of it. A draft stays the volunteer's own until it is sent.
   */
  async officeWhere(
    viewer: ProjectViewer,
    projectId: string,
  ): Promise<Prisma.ExpenseClaimWhereInput> {
    if (viewer.principal.kind === 'volunteer') this.refuse(viewer);
    const { project } = await this.projects.get(viewer, projectId);
    if (!('programId' in project)) this.refuse(viewer);
    return {
      projectId,
      status: { not: 'draft' },
      volunteer: {
        projectVolunteersVolunteer: {
          some: {
            AND: [
              { projectId },
              await this.projectVolunteers.reachable(this.prisma, viewer, project),
            ],
          },
        },
      },
    };
  }

  /** The project of a claim, without telling whether it exists. */
  async projectOf(claimId: string): Promise<string> {
    const claim = await this.prisma.expenseClaim.findUnique({
      where: { id: claimId },
      select: { projectId: true },
    });
    if (!claim) throw new ApiError('permission.not_found', 404);
    return claim.projectId;
  }

  /** One sent claim the caller reaches, with its payment once one is recorded. */
  async get(
    viewer: ProjectViewer,
    claimId: string,
  ): Promise<OfficeClaimView & { payment: PaymentView | null }> {
    const where = await this.officeWhere(viewer, await this.projectOf(claimId));
    const found = await this.prisma.expenseClaim.findFirst({
      where: { AND: [where, { id: claimId }] },
      // a claim is paid once at most
      select: { ...CLAIM, paymentsExpenseClaim: { select: PAYMENT, take: 1 } },
    });
    if (!found) throw new ApiError('permission.not_found', 404);
    const {
      paymentsExpenseClaim: [payment],
      ...claim
    } = found;
    return { ...officeView(claim), payment: payment ? paymentView(payment) : null };
  }

  /**
   * The sent claims of a project the caller reaches, newest first, of one state or of all; the
   * claimant's mobile and bank details stay on one claim's page, where they are needed to pay.
   */
  async list(viewer: ProjectViewer, projectId: string, query: PageQuery & { status?: string }) {
    const where = await this.officeWhere(viewer, projectId);
    const binding = `projects.expenseClaims|${viewer.principal.userId}|${projectId}|${query.status ?? ''}`;
    const result = await this.page(
      query.status ? { AND: [where, { status: query.status }] } : where,
      query,
      binding,
    );
    return { rows: result.rows.map(ownView), meta: result.meta };
  }

  /**
   * Decides a sent claim the caller reaches, as read (If-Match): verified with an amount for each
   * item, sent back for correction, or rejected, each with its reason; never the caller's own. A
   * claim sent back is rejected too while its project is closing.
   */
  async decide(
    viewer: ProjectViewer,
    claimId: string,
    ifMatch: string | undefined,
    body: ClaimDecisionBody,
  ): Promise<OfficeClaimView> {
    const actor = viewer.principal.userId;
    const where = await this.officeWhere(viewer, await this.projectOf(claimId));
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM expense_claims WHERE id = ${claimId}::uuid FOR UPDATE`;
      const claim = await tx.expenseClaim.findFirst({
        where: { AND: [where, { id: claimId }] },
        select: {
          projectId: true,
          status: true,
          total: true,
          updatedAt: true,
          project: { select: { status: true } },
          volunteer: { select: { userId: true } },
          expenseItemsExpenseClaim: { select: { id: true, amount: true } },
        },
      });
      if (!claim || !isClaimState(claim.status)) throw new ApiError('permission.not_found', 404);
      if (claim.volunteer.userId === actor) {
        this.access.denied(actor, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('expense_claim.own_claim', 403);
      }
      assertIfMatch(ifMatch, claim.updatedAt);
      const next = decidedState(claim.status, body.decision, claim.project.status === 'closing');
      if (!next) throw new ApiError('expense_claim.already_decided', 409);
      const now = this.clock.now();
      const decided = { status: next, decidedBy: actor, decidedAt: now, updatedBy: actor };
      let reason: string | undefined;
      let verified: string | undefined;
      if (body.decision === 'verify') {
        const checked = verifiedTotal(
          claim.expenseItemsExpenseClaim.map((i) => ({ id: i.id, amount: money(i.amount) })),
          body.items,
        );
        if (checked.problems.length)
          throw invalid(checked.problems.map((p) => ({ path: `items.${p.itemId}`, code: p.code })));
        // a claim allowed nothing is rejected with its reason, never left to wait for a payment
        if (checked.total === 0n)
          throw invalid([{ path: 'items', code: 'validation.verified_zero' }]);
        for (const item of body.items)
          await tx.expenseItem.update({
            where: { id: item.itemId },
            data: {
              verifiedAmount: item.verifiedAmount,
              verifiedReason: item.reason ?? null,
              updatedBy: actor,
            },
          });
        verified = fromPaisa(checked.total);
        await tx.expenseClaim.update({
          where: { id: claimId },
          data: { ...decided, verifiedBy: actor, verifiedAt: now, verifiedTotal: verified },
        });
      } else {
        reason = body.reason;
        await tx.expenseClaim.update({
          where: { id: claimId },
          data: {
            ...decided,
            ...(body.decision === 'return'
              ? { returnedReason: body.reason }
              : { rejectedReason: body.reason }),
          },
        });
      }
      await syncClaimed(tx, claimId, actor);
      await this.audit.record(tx, {
        action: 'expense.claim_decided',
        entityType: 'expense_claim',
        entityId: claimId,
        old: { status: claim.status, total: money(claim.total) },
        new: {
          decision: body.decision,
          status: next,
          ...(body.decision === 'verify' ? { items: body.items, verifiedTotal: verified } : {}),
        },
        reason,
      });
      await this.events.claimDecided(
        tx,
        claimId,
        claim.projectId,
        claim.volunteer.userId,
        body.decision,
        actor,
      );
    });
    return officeView(await this.read(this.prisma, claimId));
  }
}
