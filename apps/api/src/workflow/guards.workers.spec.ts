import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { type EngineApplication, GuardContext, GUARDS } from './guards.js';

/** A database whose project runs the template and whose application has that many দায়ীs. */
function database(template: string, activeDaees: number) {
  const count = vi.fn(async () => activeDaees);
  const db = {
    project: {
      findUniqueOrThrow: vi.fn(async () => ({ workflowDefinition: { key: template } })),
    },
    workAssignment: { count },
  } as unknown as Tx;
  return { db, count };
}

const context = (db: Tx) =>
  new GuardContext(
    db,
    { id: 'app', projectId: 'p' } as EngineApplication,
    { userId: 'u', kind: 'staff', access: { grants: [], instanceRevokes: [] } } as never,
    {},
    { now: () => new Date() } as never,
    'implementation',
  );

describe('the guard that the workers are assigned', () => {
  it('passes a self-reliance application with an active Local দায়ী', async () => {
    const { db, count } = database('implementation_evidence', 1);
    expect(await GUARDS['workers.assigned'](context(db))).toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: { targetType: 'application', targetId: 'app', kind: 'local_daee', activeTo: null },
    });
  });

  it('refuses one without its দায়ী', async () => {
    expect(
      await GUARDS['workers.assigned'](context(database('implementation_evidence', 0).db)),
    ).toBe(false);
  });

  it('stays unbuilt for house construction, which asks a paid volunteer too', async () => {
    await expect(
      GUARDS['workers.assigned'](context(database('construction', 1).db)),
    ).rejects.toMatchObject({ code: 'workflow.guard_not_built' });
  });
});
