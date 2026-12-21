import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { type EngineApplication, GuardContext, GUARDS } from './guards.js';

/** One stored exam result of the beneficiary, as the database answers it. */
const result = (type: 'initial' | 'final', heldOn: string, passed: boolean, at = heldOn) => ({
  id: `${type}-${heldOn}-${at}`,
  score: null,
  passed,
  createdAt: new Date(`${at}T10:00:00Z`),
  exam: {
    projectId: 'p',
    type,
    heldOn: new Date(`${heldOn}T00:00:00Z`),
    conductedByRef: { id: 'd', displayName: 'দায়ী' },
  },
});

/**
 * A database with the beneficiary's exam results and that many support payments, or the payments
 * of the given types, on a project of the workflow.
 */
function database(
  results: ReturnType<typeof result>[],
  payments: number | string[] = 0,
  workflow = 'implementation_evidence',
) {
  const findMany = vi.fn(async () => results);
  const count = vi.fn(async (args: { where: { type: string } }) =>
    typeof payments === 'number' ? payments : payments.filter((t) => t === args.where.type).length,
  );
  const db = {
    examResult: { findMany },
    payment: { count },
    project: { findUniqueOrThrow: vi.fn(async () => ({ workflowDefinition: { key: workflow } })) },
  } as unknown as Tx;
  return { db, findMany, count };
}

const context = (db: Tx, beneficiaryId: string | null = 'b') =>
  new GuardContext(
    db,
    { id: 'app', projectId: 'p', beneficiaryId } as EngineApplication,
    { userId: 'u', kind: 'staff', access: { grants: [], instanceRevokes: [] } } as never,
    {},
    { now: () => new Date() } as never,
    'implementation',
  );

describe('the guard that the beneficiary passed the final exam', () => {
  it('passes when the latest final in the project is a pass', async () => {
    const { db, findMany } = database([
      result('initial', '2026-11-01', true),
      result('final', '2026-11-20', false),
      result('final', '2026-12-01', true),
    ]);
    expect(await GUARDS['exam.passed'](context(db))).toBe(true);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { beneficiaryId: 'b', exam: { projectId: { in: ['p'] } } },
      }),
    );
  });

  it('refuses without a final, and when a later final failed', async () => {
    expect(
      await GUARDS['exam.passed'](context(database([result('initial', '2026-11-01', true)]).db)),
    ).toBe(false);
    expect(
      await GUARDS['exam.passed'](
        context(
          database([result('final', '2026-11-20', true), result('final', '2026-12-01', false)]).db,
        ),
      ),
    ).toBe(false);
  });

  it('refuses an application without a person', async () => {
    const { db, findMany } = database([result('final', '2026-12-01', true)]);
    expect(await GUARDS['exam.passed'](context(db, null))).toBe(false);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('the guard that the support is recorded', () => {
  it('passes once the beneficiary’s support is paid on the application', async () => {
    const { db, count } = database([], 1);
    expect(await GUARDS['payment.recorded'](context(db))).toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: { applicationId: 'app', type: 'beneficiary_support' },
    });
  });

  it('refuses before it', async () => {
    expect(await GUARDS['payment.recorded'](context(database([], 0).db))).toBe(false);
    expect(await GUARDS['payment.recorded'](context(database([], ['advance']).db))).toBe(false);
  });

  it('waits for an advance where the work is paid ahead, and counts nothing else there', async () => {
    const recorded = (types: string[]) => {
      const made = database([], types, 'advance_voucher');
      return { ...made, answer: GUARDS['payment.recorded'](context(made.db)) };
    };
    const sent = recorded(['advance', 'advance']);
    expect(await sent.answer).toBe(true);
    expect(sent.count).toHaveBeenCalledWith({ where: { applicationId: 'app', type: 'advance' } });
    expect(await recorded(['beneficiary_support']).answer).toBe(false);
    expect(await recorded([]).answer).toBe(false);
  });
});
