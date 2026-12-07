import { describe, expect, it, vi } from 'vitest';
import type { AccessRegistry } from '../access/registry.js';
import type { AccessService } from '../access/service.js';
import type { Clock } from '../core/clock.js';
import type { Tx } from '../core/prisma.service.js';
import { RecipientResolver } from './recipients.js';

const person = (id: string) => ({ id, kind: 'staff', language: 'bn', email: null });

/** A resolver over a stubbed transaction: each `user` rule finds that person while they exist. */
function resolver(
  existing: readonly string[],
  findMany = vi.fn(async (): Promise<ReturnType<typeof person>[]> => []),
) {
  const tx = {
    user: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        existing.includes(where.id) ? person(where.id) : null,
      ),
      findMany,
    },
  } as unknown as Tx;
  const registry = {
    permissions: new Map([
      [
        'report.decide',
        {
          defaults: [
            { role: 'program_manager' },
            { role: 'regional_program_manager' },
            { role: 'project_executive' },
          ],
          globalRolesExcluded: [],
        },
      ],
    ]),
    roles: new Map([['admin', { key: 'admin', globalScope: true }]]),
  } as unknown as AccessRegistry;
  const access = {
    scopeOfUser: vi.fn(async () => ({})),
    reaches: vi.fn(async () => true),
    // only the PM holds anything on the project the tests ask about
    holdsOnProject: vi.fn(async (userId: string) => userId === 'pm'),
  } as unknown as AccessService;
  const clock = { now: () => new Date('2026-12-03T06:00:00Z') } as Clock;
  return { tx, access, resolver: new RecipientResolver(access, registry, clock) };
}

describe('the first group that still has someone', () => {
  it('takes the first group with a person in it', async () => {
    const { tx, resolver: r } = resolver(['b', 'c']);
    const people = await r.resolve(tx, [
      { firstOf: [[{ user: 'a' }], [{ user: 'b' }], [{ user: 'c' }]] },
    ]);
    expect(people.map((p) => p.id)).toEqual(['b']);
  });

  it('leaves the actor out before it decides a group is empty', async () => {
    const { tx, resolver: r } = resolver(['a', 'b']);
    const people = await r.resolve(tx, [{ firstOf: [[{ user: 'a' }], [{ user: 'b' }]] }], 'a');
    expect(people.map((p) => p.id)).toEqual(['b']);
  });

  it('finds nobody when every group is empty', async () => {
    const { tx, resolver: r } = resolver([]);
    expect(await r.resolve(tx, [{ firstOf: [[{ user: 'a' }], [{ user: 'b' }]] }])).toEqual([]);
  });
});

describe('the people of other rules who hold a permission on a project', () => {
  it('keeps only those who hold it, asked inside the transaction', async () => {
    const { tx, access, resolver: r } = resolver(['pm', 'rpm']);
    const people = await r.resolve(tx, [
      {
        holding: {
          permission: 'budget.view',
          projectId: 'project-1',
          of: [{ user: 'pm' }, { user: 'rpm' }],
        },
      },
    ]);
    expect(people.map((p) => p.id)).toEqual(['pm']);
    expect(access.holdsOnProject).toHaveBeenCalledWith('rpm', 'budget.view', 'project-1', tx);
  });

  it('still leaves the actor out', async () => {
    const { tx, resolver: r } = resolver(['pm']);
    const rule = { holding: { permission: 'budget.view', projectId: 'p', of: [{ user: 'pm' }] } };
    expect(await r.resolve(tx, [rule], 'pm')).toEqual([]);
  });
});

describe('the holders of a permission through some roles', () => {
  it('asks only for those roles and counts no panel grant', async () => {
    const findMany = vi.fn(async () => [person('rpm')]);
    const { tx, resolver: r } = resolver([], findMany);
    const people = await r.resolve(tx, [
      {
        holders: {
          permission: 'report.decide',
          entity: 'application',
          target: { applicationId: 'x' },
          withoutGlobalRoles: true,
          roles: ['regional_program_manager', 'project_executive'],
        },
      },
    ]);
    expect(people.map((p) => p.id)).toEqual(['rpm']);
    const where = (findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0]
      .where;
    expect(where).not.toHaveProperty('OR');
    expect(where).toMatchObject({
      userRolesUser: {
        some: { roleKey: { in: ['regional_program_manager', 'project_executive'] } },
      },
    });
  });

  it('keeps the panel grants without a role filter', async () => {
    const findMany = vi.fn(async (): Promise<ReturnType<typeof person>[]> => []);
    const { tx, resolver: r } = resolver([], findMany);
    await r.resolve(tx, [
      {
        holders: {
          permission: 'report.decide',
          entity: 'application',
          target: { applicationId: 'x' },
        },
      },
    ]);
    const where = (findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0]
      .where;
    expect(where).toHaveProperty('OR');
  });
});
