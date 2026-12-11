import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import * as f from './support/fixtures.js';

// The room an approval has under a project's target and its allocated budget, read by the office
// before it approves: the target, the approvals so far, the room left and what the approvals about
// to be made would pass. A warning only, and never a money figure.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const as = (userId: string) => login(h, accounts.get(userId)!);
const room = (s: Session, projectId: string, count?: number | string) =>
  request(h.server())
    .get(`/api/v1/projects/${projectId}/approval-room`)
    .query(count === undefined ? {} : { count })
    .set(bearer(s));

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
});
afterAll(async () => h.close());

/**
 * An active project of the PM's program in the Dhaka area, with a target of 3 at 100 taka each,
 * its budget allocated, and two applications approved.
 */
async function projectWithTwoApproved(cost: string | null = '100.00') {
  const p = await f.project(h.db, {
    program_id: world.a1.program,
    status: 'active',
    target_beneficiaries: 3,
    cost_per_beneficiary: cost,
  });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), p.id, world.dhaka.division, world.users.rpmDhaka],
  );
  const ledger = (bucket: string, amount: string) =>
    h.db.query(
      `INSERT INTO budget_ledger (id, project_id, bucket, amount, reference_type, reference_id)
       VALUES ($1, $2, $3, $4, 'payment', $5)`,
      [randomUUID(), p.id, bucket, amount, randomUUID()],
    );
  if (cost) {
    await ledger('allocated', '300.00');
    await ledger('approved', '200.00');
  }
  for (let i = 0; i < 2; i += 1)
    await f.application(
      h.db,
      { project: p, loc: world.dhaka },
      {
        status: 'approved',
        approved_at: new Date(),
        beneficiary_id: await f.beneficiary(h.db, world.dhaka),
      },
    );
  return p.id;
}

describe('the approval room', () => {
  it('tells the PM the room left and what one or two more approvals would pass', async () => {
    const id = await projectWithTwoApproved();
    const pm = await as(world.users.pm);
    const one = await room(pm, id);
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.data).toEqual({ target: 3, approved: 2, targetRoom: 1, warnings: [] });
    const two = await room(pm, id, 2);
    expect(two.body.data).toEqual({
      target: 3,
      approved: 2,
      targetRoom: 1,
      warnings: ['over_target', 'over_budget'],
    });
  });

  it('answers an RPM of the area with no money figure', async () => {
    const id = await projectWithTwoApproved();
    const res = await room(await as(world.users.rpmDhaka), id, 1);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(Object.keys(res.body.data).sort()).toEqual([
      'approved',
      'target',
      'targetRoom',
      'warnings',
    ]);
  });

  it('never warns of the budget on a project without a cost per beneficiary', async () => {
    const id = await projectWithTwoApproved(null);
    const res = await room(await as(world.users.pm), id, 2);
    expect(res.body.data).toMatchObject({ targetRoom: 1, warnings: ['over_target'] });
  });

  it('asks a count of 1 to 100000', async () => {
    const id = await projectWithTwoApproved();
    const pm = await as(world.users.pm);
    expect((await room(pm, id, 0)).status).toBe(422);
    expect((await room(pm, id, 100_001)).status).toBe(422);
    expect((await room(pm, id, 'many')).status).toBe(422);
  });

  it('answers no target and no warning to an official who may not see the budget', async () => {
    const id = await projectWithTwoApproved();
    const media = await account(h.db, { kind: 'staff', role: 'media_team' });
    const res = await room(await login(h, media), id, 2);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({ target: null, approved: 2, targetRoom: null, warnings: [] });
  });

  it('refuses an RPM of another region and a volunteer', async () => {
    const id = await projectWithTwoApproved();
    expect((await room(await as(world.users.rpmRangpur), id)).status).toBe(404);
    expect((await room(await as(world.users.general), id)).status).toBe(403);
  });
});
