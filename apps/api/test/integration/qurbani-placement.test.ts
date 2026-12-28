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

// The placement of a Qurbani session's donors in animals, and the animal list.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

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
  return id;
}

let order = 0;
/** A donor written straight into the session, each one later than the last. */
async function donor(
  projectId: string,
  name: string,
  cowShares: number,
  goats = 0,
  approval = 'approved',
) {
  const id = randomUUID();
  order += 1;
  await h.db.query(
    `INSERT INTO donors (id, project_id, source, name, amount, cow_shares, goat_count,
                         approval_status, created_at)
     VALUES ($1, $2, 'manual', $3, 14000, $4, $5, $6, now() + make_interval(secs => $7))`,
    [id, projectId, name, cowShares, goats, approval, order],
  );
  return id;
}

const place = (s: Session, projectId: string, key = randomUUID()) =>
  api()
    .post(`/api/v1/projects/${projectId}/animal-placement`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send({});
const animals = (s: Session, projectId: string, query: object = {}) =>
  api().get(`/api/v1/projects/${projectId}/animals`).query(query).set(bearer(s));

/** Each animal of the session as "cow-1: A3 B4", for a plain comparison. */
async function layout(projectId: string) {
  const { rows } = await h.db.query<{ label: string }>(
    `SELECT a.type || '-' || a.number || ':' ||
            coalesce(string_agg(' ' || d.name || s.shares, '' ORDER BY d.created_at), '') AS label
       FROM animals a
       LEFT JOIN animal_shares s ON s.animal_id = a.id
       LEFT JOIN donors d ON d.id = s.donor_id
      WHERE a.project_id = $1
      GROUP BY a.id, a.type, a.number
      ORDER BY a.type, a.number`,
    [projectId],
  );
  return rows.map((r) => r.label);
}

async function animalId(projectId: string, type: string, number: number) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM animals WHERE project_id = $1 AND type = $2 AND number = $3`,
    [projectId, type, number],
  );
  return rows[0]!.id;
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
});

afterAll(async () => {
  await h.close();
});

describe('the placement press', () => {
  it("keeps each donor's cow shares in one cow, fills whole cows, and makes a goat each", async () => {
    const projectId = await session();
    for (const [name, shares, goats] of [
      ['A', 3, 0],
      ['B', 4, 0],
      ['C', 2, 0],
      ['D', 5, 0],
      ['E', 7, 0],
      ['F', 10, 0],
      ['G', 1, 0],
      ['H', 0, 2],
      ['I', 6, 0],
      ['J', 1, 0],
    ] as const)
      await donor(projectId, name, shares, goats);
    const waiting = await donor(projectId, 'K', 0, 0);
    await donor(projectId, 'R', 2, 0, 'rejected');
    const cancelled = await donor(projectId, 'X', 2);
    await h.db.query(
      `UPDATE donors SET cancelled_at = now(), cancelled_by = $2, cancel_reason = 'test' WHERE id = $1`,
      [cancelled, world.users.rpmDhaka],
    );

    const rpm = await as(world.users.rpmDhaka);
    const res = await place(rpm, projectId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ placedDonors: 10, cows: 6, goats: 2, shares: 41 });
    expect(res.body.data.needsCount).toEqual([{ id: waiting, name: 'K' }]);
    expect(await layout(projectId)).toEqual([
      'cow-1: A3 B4',
      'cow-2: C2 D5',
      'cow-3: E7',
      'cow-4: F7',
      'cow-5: F3 G1 J1',
      'cow-6: I6',
      'goat-1: H1',
      'goat-2: H1',
    ]);
    const { rows } = await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'animal.placement' AND entity_id = $1`,
      [projectId],
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('places a later donor in a cow not yet notified, leaves a notified one alone, and replays a key', async () => {
    const projectId = await session();
    await donor(projectId, 'A', 5);
    await donor(projectId, 'B', 1);
    const rpm = await as(world.users.rpmDhaka);
    await place(rpm, projectId);
    await h.db.query(`UPDATE animals SET flow_state = 'notified' WHERE id = $1`, [
      await animalId(projectId, 'cow', 1),
    ]);
    await donor(projectId, 'C', 1);
    const key = randomUUID();
    const second = await place(rpm, projectId, key);
    expect(second.body.data).toMatchObject({ placedDonors: 1, cows: 1 });
    const replay = await place(rpm, projectId, key);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data).toEqual(second.body.data);
    expect(await layout(projectId)).toEqual(['cow-1: A5 B1', 'cow-2: C1']);
    expect((await place(rpm, projectId)).body.data).toMatchObject({ placedDonors: 0, cows: 0 });
  });

  it('fills an animal emptied by a cancel first, keeping its number', async () => {
    const projectId = await session();
    await donor(projectId, 'A', 7);
    const b = await donor(projectId, 'B', 7);
    await donor(projectId, 'G', 0, 1);
    const rpm = await as(world.users.rpmDhaka);
    await place(rpm, projectId);
    await api()
      .post(`/api/v1/donors/${b}/cancel`)
      .set(bearer(rpm))
      .send({ reason: 'paid twice by mistake' });
    await donor(projectId, 'C', 3);
    await place(rpm, projectId);
    expect(await layout(projectId)).toEqual(['cow-1: A7', 'cow-2: C3', 'goat-1: G1']);
  });

  it('never puts more than seven shares in a cow when two presses run at once', async () => {
    const projectId = await session();
    for (let i = 0; i < 12; i += 1) await donor(projectId, `D${i}`, 3);
    const rpm = await as(world.users.rpmDhaka);
    const [a, b] = await Promise.all([place(rpm, projectId), place(rpm, projectId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.data.placedDonors + b.body.data.placedDonors).toBe(12);
    const { rows } = await h.db.query<{ most: number; placed: number }>(
      `SELECT (SELECT max(t) FROM (SELECT sum(s.shares) AS t FROM animal_shares s
                 JOIN animals a ON a.id = s.animal_id WHERE a.project_id = $1
                 GROUP BY s.animal_id) x)::int AS most,
              (SELECT count(DISTINCT donor_id) FROM animal_shares s JOIN animals a
                 ON a.id = s.animal_id WHERE a.project_id = $1)::int AS placed`,
      [projectId],
    );
    expect(rows[0]).toEqual({ most: 6, placed: 12 });
  });

  it('leaves out a donor cancelled while the press waits for their row', async () => {
    const projectId = await session();
    await donor(projectId, 'A', 3);
    const gone = await donor(projectId, 'B', 2);
    const rpm = await as(world.users.rpmDhaka);
    // another official's cancel holds the donor's row while the press starts
    await h.db.query('BEGIN');
    await h.db.query(`SELECT id FROM donors WHERE id = $1 FOR UPDATE`, [gone]);
    const pressing = place(rpm, projectId).then((r) => r);
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await h.db.query('SELECT pg_stat_clear_snapshot()');
      const { rows } = await h.db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND datname = current_database() AND pid <> pg_backend_pid()`,
      );
      waiting = rows[0]!.n > 0;
    }
    await h.db.query(
      `UPDATE donors SET cancelled_at = now(), cancelled_by = $2, cancel_reason = 'paid twice'
        WHERE id = $1`,
      [gone, world.users.rpmDhaka],
    );
    await h.db.query('COMMIT');
    expect(waiting).toBe(true);
    const res = await pressing;
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ placedDonors: 1, shares: 3 });
    expect(await layout(projectId)).toEqual(['cow-1: A3']);
    const { rows } = await h.db.query<{ placed_at: Date | null }>(
      `SELECT placed_at FROM donors WHERE id = $1`,
      [gone],
    );
    expect(rows[0]!.placed_at).toBeNull();
  });

  it('asks for a token and an Idempotency-Key, and refuses a filter it does not know', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const anonymous = await api()
      .post(`/api/v1/projects/${projectId}/animal-placement`)
      .set('Idempotency-Key', randomUUID())
      .send({});
    expect(anonymous.status).toBe(401);
    expect((await api().get(`/api/v1/projects/${projectId}/animals`)).status).toBe(401);
    const keyless = await api()
      .post(`/api/v1/projects/${projectId}/animal-placement`)
      .set(bearer(rpm))
      .send({});
    expect(keyless.status).toBe(422);
    expect((await animals(rpm, projectId, { state: 'eaten' })).status).toBe(422);
    expect((await animals(rpm, projectId, { full: 'maybe' })).status).toBe(422);
  });

  it('is refused to another region, the Finance Team and a session that takes no donors', async () => {
    const projectId = await session();
    expect((await place(await as(world.users.rpmRangpur), projectId)).status).toBe(404);
    expect((await place(await as(finance), projectId)).status).toBe(403);
    const { id: plain } = await f.project(h.db, { status: 'active' });
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), plain, world.dhaka.division, world.users.rpmDhaka],
    );
    const none = await place(await as(world.users.rpmDhaka), plain);
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('donor.not_donor_project');
  });
});

describe('the animal list', () => {
  async function placed() {
    const projectId = await session();
    await donor(projectId, 'Amina', 7);
    await donor(projectId, 'Bashir', 3);
    await donor(projectId, 'Chand', 0, 1);
    await place(await as(world.users.rpmDhaka), projectId);
    return projectId;
  }

  it('shows each animal with its donors, free shares and step, by its filters', async () => {
    const projectId = await placed();
    const rpm = await as(world.users.rpmDhaka);
    const all = await animals(rpm, projectId);
    expect(all.status).toBe(200);
    expect(all.body.meta.total).toBe(3);
    const cow2 = all.body.data.find((a: { type: string; number: number }) => a.number === 2);
    expect(cow2).toMatchObject({
      type: 'cow',
      totalShares: 7,
      taken: 3,
      free: 4,
      full: false,
      state: 'imported',
      volunteer: null,
      spot: null,
      shares: [expect.objectContaining({ name: 'Bashir', shares: 3 })],
      photos: [],
    });
    const full = await animals(rpm, projectId, { full: 'yes' });
    expect(
      full.body.data.map((a: { type: string; number: number }) => `${a.type}-${a.number}`),
    ).toEqual(['cow-1', 'goat-1']);
    expect((await animals(rpm, projectId, { type: 'goat' })).body.data).toHaveLength(1);
    expect((await animals(rpm, projectId, { allocated: 'yes' })).body.data).toEqual([]);
    expect((await animals(rpm, projectId, { state: 'notified' })).body.data).toEqual([]);

    const one = await api().get(`/api/v1/animals/${cow2.id}`).set(bearer(rpm));
    expect(one.status).toBe(200);
    expect(one.body.data).toMatchObject({ id: cow2.id, free: 4 });
  });

  it('hides donor names from a reader outside the donor class', async () => {
    const projectId = await placed();
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
       VALUES ($1, $2, 'animal.allocate', 'grant', 'GLOBAL', 'Test override', $3)`,
      [randomUUID(), finance, world.users.admin],
    );
    const res = await animals(await as(finance), projectId);
    expect(res.status).toBe(200);
    const shares = res.body.data.flatMap((a: { shares: object[] }) => a.shares);
    expect(shares.length).toBeGreaterThan(0);
    for (const s of shares) {
      expect(s).not.toHaveProperty('name');
      expect(s).not.toHaveProperty('donorId');
    }
  });

  it('is refused to another region and to a volunteer', async () => {
    const projectId = await placed();
    const cow = await animalId(projectId, 'cow', 1);
    const rangpur = await as(world.users.rpmRangpur);
    expect((await animals(rangpur, projectId)).status).toBe(404);
    expect((await api().get(`/api/v1/animals/${cow}`).set(bearer(rangpur))).status).toBe(404);
    const volunteer = await as(world.users.general);
    expect((await api().get(`/api/v1/animals/${cow}`).set(bearer(volunteer))).status).toBe(403);
  });
});
