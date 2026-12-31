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

// The donor list of a Qurbani session, a donor entered by hand, a count changed and a cancel.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
let media: string;
let procurement: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

/** A Qurbani session of its own per test, so the donors of one never meet another's. */
async function session() {
  const { id } = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, $3)`,
    [randomUUID(), id, JSON.stringify({ cow_share_price: '14000', goat_price: '16000' })],
  );
  // the region's Project Executive works on the session
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, $5)`,
    [randomUUID(), id, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
  return id;
}

const hand = {
  name: 'Jamila Khatun',
  mobile: '+880 1712-000111',
  email: 'jamila@example.org',
  amount: '28000',
  purpose: 'cow_share',
  cowShares: 2,
  goats: 0,
  comment: 'paid at the office',
};

const create = (s: Session, projectId: string, body: object = hand, key = randomUUID()) =>
  api()
    .post(`/api/v1/projects/${projectId}/donors`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send(body);
const list = (s: Session, projectId: string, query: object = {}) =>
  api().get(`/api/v1/projects/${projectId}/donors`).query(query).set(bearer(s));
const shares = (s: Session, donorId: string, version: string, body: object) =>
  api()
    .patch(`/api/v1/donors/${donorId}/shares`)
    .set(bearer(s))
    .set('If-Match', version)
    .send(body);
const cancel = (s: Session, donorId: string, reason = 'paid twice by mistake') =>
  api().post(`/api/v1/donors/${donorId}/cancel`).set(bearer(s)).send({ reason });

/** A cow of the session holding the donor's shares, in the given state of its work. */
async function cowWith(projectId: string, donorId: string, count: number, flowState = 'imported') {
  const animalId = randomUUID();
  const { rows } = await h.db.query<{ n: number }>(
    `SELECT coalesce(max(number), 0) + 1 AS n FROM animals WHERE project_id = $1`,
    [projectId],
  );
  await h.db.query(
    `INSERT INTO animals (id, project_id, type, number, total_shares, flow_state)
     VALUES ($1, $2, 'cow', $3, 7, $4)`,
    [animalId, projectId, rows[0]!.n, flowState],
  );
  await h.db.query(
    `INSERT INTO animal_shares (id, animal_id, donor_id, shares) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), animalId, donorId, count],
  );
  await h.db.query(`UPDATE donors SET placed_at = now() WHERE id = $1`, [donorId]);
  return animalId;
}

async function audits(entityId: string) {
  const { rows } = await h.db.query<{ action: string; reason: string | null }>(
    `SELECT action, reason FROM audit_log WHERE entity_id = $1 ORDER BY id`,
    [entityId],
  );
  return rows;
}

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(
    h.db,
    { staff: make('staff'), volunteerUser: make('volunteer') },
    { atWork: true },
  );
  finance = await make('staff')('finance_team');
  media = await make('staff')('media_team');
  procurement = await make('staff')('procurement_team');
});

afterAll(async () => {
  await h.close();
});

describe('a donor entered by hand', () => {
  it('is approved at once by the official who writes it, with the contact stored in one form', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const res = await create(rpm, projectId);
    expect(res.status).toBe(201);
    const donor = res.body.data;
    expect(donor).toMatchObject({
      source: 'manual',
      name: 'Jamila Khatun',
      mobile: '01712000111',
      email: 'jamila@example.org',
      amount: '28000.00',
      cowShares: 2,
      goats: 0,
      sharesProposed: false,
      approvalStatus: 'approved',
      mismatch: false,
      placed: false,
      cancelled: null,
      animals: [],
    });
    const { rows } = await h.db.query<{ approved_by: string; approved_by_name: string }>(
      `SELECT approved_by, approved_by_name FROM donors WHERE id = $1`,
      [donor.id],
    );
    expect(rows[0]!.approved_by).toBe(world.users.rpmDhaka);
    expect(donor.approvedByName).toBe(rows[0]!.approved_by_name);
    expect(rows[0]!.approved_by_name).toBeTruthy();
    expect((await audits(donor.id)).map((a) => a.action)).toEqual(['donor.created']);
  });

  it('warns when the amount does not match the counts, and refuses a donor with no count', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const off = await create(rpm, projectId, { ...hand, amount: '27999' });
    expect(off.body.data.mismatch).toBe(true);
    const none = await create(rpm, projectId, { ...hand, cowShares: 0, goats: 0 });
    expect(none.status).toBe(422);
    expect(none.body.error.details[0].code).toBe('qurbani.count_required');
  });

  it('refuses a transaction id the session already has', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    expect((await create(rpm, projectId, { ...hand, transactionId: 'CASH-1' })).status).toBe(201);
    const again = await create(rpm, projectId, { ...hand, transactionId: 'CASH-1' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('qurbani.transaction_taken');
  });
});

describe('the donor list', () => {
  it('finds a donor by transaction id, name or mobile and filters by source, placement and cancel', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const a = (await create(rpm, projectId, { ...hand, transactionId: 'CASH-77' })).body.data;
    const b = (await create(rpm, projectId, { ...hand, name: 'Selim Reza', mobile: '01911000222' }))
      .body.data;
    await cowWith(projectId, b.id, 2);

    const byTx = await list(rpm, projectId, { q: 'CASH-77' });
    expect(byTx.status).toBe(200);
    expect(byTx.body.data.map((d: { id: string }) => d.id)).toEqual([a.id]);
    expect(byTx.body.meta.total).toBe(1);
    expect((await list(rpm, projectId, { q: 'selim' })).body.data[0].id).toBe(b.id);
    expect((await list(rpm, projectId, { q: '01911000222' })).body.data[0].id).toBe(b.id);

    const placed = await list(rpm, projectId, { placed: 'yes' });
    expect(placed.body.data.map((d: { id: string }) => d.id)).toEqual([b.id]);
    expect(placed.body.data[0].animals).toEqual([
      expect.objectContaining({ type: 'cow', number: 1, shares: 2 }),
    ]);
    expect((await list(rpm, projectId, { placed: 'no' })).body.data[0].id).toBe(a.id);
    expect((await list(rpm, projectId, { source: 'ssl_sheet' })).body.data).toEqual([]);
    await cancel(rpm, a.id);
    expect((await list(rpm, projectId, { cancelled: 'yes' })).body.data[0].id).toBe(a.id);
  });

  it('is read by a Project Executive and refused to the Finance, Media and Procurement Teams and a volunteer', async () => {
    const projectId = await session();
    await create(await as(world.users.rpmDhaka), projectId);
    const executive = await list(await as(world.users.executive), projectId);
    expect(executive.status).toBe(200);
    expect(executive.body.data[0].name).toBe('Jamila Khatun');
    expect((await list(await as(finance), projectId)).status).toBe(403);
    expect((await list(await as(media), projectId)).status).toBe(403);
    expect((await list(await as(procurement), projectId)).status).toBe(403);
    expect((await list(await as(world.users.general), projectId)).status).toBe(403);
    expect((await list(await as(world.users.rpmRangpur), projectId)).status).toBe(404);
  });
});

describe('a count changed before placement', () => {
  it('is stored and audited, and refused once the shares are placed or the version is old', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const donor = (await create(rpm, projectId)).body.data;
    const changed = await shares(rpm, donor.id, donor.version, { cowShares: 1, goats: 1 });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toMatchObject({ cowShares: 1, goats: 1, sharesProposed: false });
    expect((await audits(donor.id)).map((a) => a.action)).toEqual([
      'donor.created',
      'donor.shares_changed',
    ]);
    const stale = await shares(rpm, donor.id, donor.version, { cowShares: 3, goats: 0 });
    expect(stale.status).toBe(412);

    await cowWith(projectId, donor.id, 1);
    const now = (await list(rpm, projectId)).body.data[0];
    const placed = await shares(rpm, donor.id, now.version, { cowShares: 3, goats: 0 });
    expect(placed.status).toBe(409);
    expect(placed.body.error.code).toBe('qurbani.donor_placed');
  });

  it('refuses an official of another region on the count and the cancel', async () => {
    const projectId = await session();
    const donor = (await create(await as(world.users.rpmDhaka), projectId)).body.data;
    const rangpur = await as(world.users.rpmRangpur);
    expect(
      (await shares(rangpur, donor.id, donor.version, { cowShares: 1, goats: 0 })).status,
    ).toBe(404);
    expect((await cancel(rangpur, donor.id)).status).toBe(404);
    expect((await cancel(await as(finance), donor.id)).status).toBe(403);
  });
});

describe('a donor cancelled with a reason', () => {
  it('frees their shares in the cow and keeps the donor, marked, until the pre-notification', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const donor = (await create(rpm, projectId, { ...hand, cowShares: 7 })).body.data;
    const cow = await cowWith(projectId, donor.id, 7);
    const full = await h.db.query<{ status: string }>(`SELECT status FROM animals WHERE id = $1`, [
      cow,
    ]);
    expect(full.rows[0]!.status).toBe('full');

    const res = await cancel(rpm, donor.id);
    expect(res.status).toBe(200);
    expect(res.body.data.cancelled).toMatchObject({ reason: 'paid twice by mistake' });
    expect(res.body.data.animals).toEqual([]);
    const after = await h.db.query<{ status: string; held: number }>(
      `SELECT status, (SELECT count(*)::int FROM animal_shares WHERE animal_id = $1) AS held
         FROM animals WHERE id = $1`,
      [cow],
    );
    expect(after.rows[0]).toEqual({ status: 'empty', held: 0 });
    expect(await audits(donor.id)).toContainEqual({
      action: 'donor.cancelled',
      reason: 'paid twice by mistake',
    });
    const twice = await cancel(rpm, donor.id);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('qurbani.donor_cancelled');
  });

  it('is refused once one of their animals is past its pre-notification', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const donor = (await create(rpm, projectId)).body.data;
    await cowWith(projectId, donor.id, 2, 'notified');
    const res = await cancel(rpm, donor.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('qurbani.donor_notified');
    const short = await api()
      .post(`/api/v1/donors/${donor.id}/cancel`)
      .set(bearer(rpm))
      .send({ reason: 'no' });
    expect(short.status).toBe(422);
  });
});

describe('the edges of the donor writes', () => {
  async function count(projectId: string) {
    const { rows } = await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM donors WHERE project_id = $1`,
      [projectId],
    );
    return rows[0]!.n;
  }

  it('writes a donor once for one key, however often it is sent', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const key = randomUUID();
    const first = await create(rpm, projectId, hand, key);
    const again = await create(rpm, projectId, hand, key);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(await count(projectId)).toBe(1);
    const keyless = await api()
      .post(`/api/v1/projects/${projectId}/donors`)
      .set(bearer(rpm))
      .send(hand);
    expect(keyless.status).toBe(422);
  });

  it('lets a cancelled donor be entered again under the same transaction id', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const first = (await create(rpm, projectId, { ...hand, transactionId: 'CASH-9' })).body.data;
    await cowWith(projectId, first.id, 2);
    expect((await cancel(rpm, first.id)).status).toBe(200);
    const again = await create(rpm, projectId, { ...hand, transactionId: 'CASH-9', cowShares: 3 });
    expect(again.status).toBe(201);
    expect(again.body.data).toMatchObject({ transactionId: 'CASH-9', cowShares: 3 });
  });

  it('refuses the cancel once a pre-notification message went to the donor', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const donor = (await create(rpm, projectId)).body.data;
    const cow = await cowWith(projectId, donor.id, 2);
    await h.db.query(
      `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status)
       VALUES ($1, $2, $3, 'pre_notification', 'email', 'queued')`,
      [randomUUID(), donor.id, cow],
    );
    const res = await cancel(rpm, donor.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('qurbani.donor_notified');
  });

  it('refuses every write on a closed session and keeps its list readable', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const donor = (await create(rpm, projectId)).body.data;
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [projectId]);
    for (const res of [
      await create(rpm, projectId),
      await shares(rpm, donor.id, donor.version, { cowShares: 1, goats: 0 }),
      await cancel(rpm, donor.id),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('project.read_only');
    }
    expect((await list(rpm, projectId)).status).toBe(200);
  });

  it('refuses the hand entry to the Finance Team, a volunteer and another region, writing nothing', async () => {
    const projectId = await session();
    expect((await create(await as(finance), projectId)).status).toBe(403);
    expect((await create(await as(world.users.general), projectId)).status).toBe(403);
    expect((await create(await as(world.users.rpmRangpur), projectId)).status).toBe(404);
    expect(await count(projectId)).toBe(0);
  });

  it('finds a Bengali name typed with a composed letter and a mobile typed in another form', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    // the same name, once with the composed letter and once with its two parts
    const composed = 'Md \u09AE\u09BF\u09DF\u09BE';
    const parts = 'Md \u09AE\u09BF\u09AF\u09BC\u09BE';
    const donor = (await create(rpm, projectId, { ...hand, name: composed, mobile: '01911000222' }))
      .body.data;
    for (const q of [composed, parts, '+880 1911-000222'])
      expect(
        (await list(rpm, projectId, { q })).body.data.map((d: { id: string }) => d.id),
      ).toEqual([donor.id]);
  });
});
