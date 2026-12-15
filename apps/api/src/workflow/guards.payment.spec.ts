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

/** A database with the beneficiary's exam results and that many support payments. */
function database(results: ReturnType<typeof result>[], payments = 0) {
  const findMany = vi.fn(async () => results);
  const count = vi.fn(async () => payments);
  const db = { examResult: { findMany }, payment: { count } } as unknown as Tx;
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
  });
});
