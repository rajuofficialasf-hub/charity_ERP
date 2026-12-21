import { ADVANCE_VOUCHER_WORKFLOW, ADVANCED_WHILE } from '@css/shared/expenses';
import { fromPaisa, sumPaisa } from '@css/shared/projects';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import type { AccessService } from '../access/service.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { reachesApplication } from './callers.js';

/** The permission that records an advance, and the one that reads a project's money. */
const ADVANCE_PERMISSION = 'payment.record';
const MONEY_PERMISSION = 'ledger.view';

const amount = z.string().regex(/^\d+\.\d{2}$/);
/** The advances of an application paid ahead, as its record shows them (contract `ApplicationAdvances`). */
export const applicationAdvancesSchema = z.object({
  /** Each advance sent, in the order it was recorded. */
  items: z.array(
    z.object({
      id: z.uuid(),
      paidOn: z.iso.date(),
      amount,
      methodCode: z.string(),
      transactionId: z.string().nullable(),
    }),
  ),
  total: amount,
  /** The project's planned cost of one application, for a reader of the project's money only. */
  plannedCost: amount.nullable(),
  /** Whether the reader may record an advance now. */
  mayRecord: z.boolean(),
});
export type ApplicationAdvances = z.infer<typeof applicationAdvancesSchema>;

interface AdvancedApplication {
  id: string;
  projectId: string;
  status: string;
  ownerVolunteerId: string | null;
}

/** Whether the application takes an advance now: approved, not settled yet, and in a volunteer's hands. */
export const takesAdvance = (application: {
  status: string;
  ownerVolunteerId: string | null;
}): boolean => ADVANCED_WHILE.includes(application.status) && application.ownerVolunteerId !== null;

/**
 * Who reads the money of an application paid ahead: the volunteer who holds it (the money goes to
 * them) and a reader of the project's money; nobody else, the user who only created the
 * application included.
 */
export async function seesAdvances(
  db: PrismaService | Tx,
  access: AccessService,
  principal: Principal,
  application: { projectId: string; ownerVolunteerId: string | null },
): Promise<{ readsMoney: boolean; holdsIt: boolean }> {
  const readsMoney =
    principal.kind === 'staff' &&
    (await access.holdsOnProject(principal.userId, MONEY_PERMISSION, application.projectId));
  const holdsIt =
    principal.kind === 'volunteer' &&
    application.ownerVolunteerId !== null &&
    (await db.volunteer.count({
      where: { id: application.ownerVolunteerId, userId: principal.userId },
    })) > 0;
  return { readsMoney, holdsIt };
}

/**
 * The advances of an application of a project paid ahead, for those who read its money; null for
 * any other reader and on any other workflow.
 */
export async function advancesForRecord(
  db: PrismaService | Tx,
  access: AccessService,
  principal: Principal,
  effective: EffectiveAccess,
  application: AdvancedApplication,
  workflow: string,
): Promise<ApplicationAdvances | null> {
  if (workflow !== ADVANCE_VOUCHER_WORKFLOW) return null;
  const { readsMoney, holdsIt } = await seesAdvances(db, access, principal, application);
  if (!holdsIt && !readsMoney) return null;
  const [rows, project] = await Promise.all([
    db.payment.findMany({
      where: { applicationId: application.id, type: 'advance' },
      orderBy: { id: 'asc' },
      select: { id: true, paidOn: true, amount: true, methodCode: true, transactionId: true },
    }),
    db.project.findUniqueOrThrow({
      where: { id: application.projectId },
      select: { status: true, costPerBeneficiary: true },
    }),
  ]);
  const items = rows.map((p) => ({
    id: p.id,
    paidOn: p.paidOn.toISOString().slice(0, 10),
    amount: p.amount.toFixed(2),
    methodCode: p.methodCode,
    transactionId: p.transactionId,
  }));
  return {
    items,
    total: fromPaisa(sumPaisa(items.map((i) => i.amount))),
    plannedCost: readsMoney ? (project.costPerBeneficiary?.toFixed(2) ?? null) : null,
    mayRecord:
      principal.kind === 'staff' &&
      project.status === 'active' &&
      takesAdvance(application) &&
      (await reachesApplication(access, principal, effective, ADVANCE_PERMISSION, application.id)),
  };
}
