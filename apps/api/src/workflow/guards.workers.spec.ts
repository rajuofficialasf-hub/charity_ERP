import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { type EngineApplication, GuardContext, GUARDS } from './guards.js';

type Held = Partial<Record<'local_daee' | 'paid_volunteer', number>>;

/** A database whose project runs the template and whose application holds those people. */
function database(template: string, held: Held) {
  const count = vi.fn(async (args: { where: { kind: keyof Held } }) => held[args.where.kind] ?? 0);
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
    const { db, count } = database('implementation_evidence', { local_daee: 1 });
    expect(await GUARDS['workers.assigned'](context(db))).toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: { targetType: 'application', targetId: 'app', kind: 'local_daee', activeTo: null },
    });
  });

  it('refuses one without its দায়ী', async () => {
    expect(
      await GUARDS['workers.assigned'](context(database('implementation_evidence', {}).db)),
    ).toBe(false);
  });

  it('asks a house for both its Local দায়ী and its paid volunteer', async () => {
    const check = (held: Held) =>
      GUARDS['workers.assigned'](context(database('construction', held).db));
    expect(await check({})).toBe(false);
    expect(await check({ local_daee: 1 })).toBe(false);
    expect(await check({ paid_volunteer: 1 })).toBe(false);
    expect(await check({ local_daee: 1, paid_volunteer: 1 })).toBe(true);
  });

  it('stays unbuilt for a workflow that has no such people', async () => {
    await expect(
      GUARDS['workers.assigned'](context(database('distribution', { local_daee: 1 }).db)),
    ).rejects.toMatchObject({ code: 'workflow.guard_not_built' });
  });
});
