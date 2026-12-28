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

// The animals of a Qurbani session given to a volunteer with their spot, and the cancel of that.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
/** Two Dhaka volunteers who take part in every session of the tests, and one who takes part in none. */
let first: string;
let second: string;
let idle: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

async function volunteerId(userId: string) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM volunteers WHERE user_id = $1`,
    [userId],
  );
  return rows[0]!.id;
}

async function takePart(projectId: string, userId: string, region = world.dhaka.division) {
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set,
                                     assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', $5, 'accepted')`,
    [randomUUID(), projectId, await volunteerId(userId), region, world.users.rpmDhaka],
  );
}

let order = 0;
async function donor(projectId: string, cowShares: number, goats = 0) {
  order += 1;
  await h.db.query(
    `INSERT INTO donors (id, project_id, source, name, amount, cow_shares, goat_count,
                         approval_status, created_at)
     VALUES ($1, $2, 'manual', $3, 14000, $4, $5, 'approved', now() + make_interval(secs => $6))`,
    [randomUUID(), projectId, `Donor ${order}`, cowShares, goats, order],
  );
}

/** A session with a full cow (cow 1), a cow of four shares (cow 2) and five goats, placed. */
async function session() {
  const { id } = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, '{}')`,
    [randomUUID(), id],
  );
  await takePart(id, first);
  await takePart(id, second);
  await donor(id, 7);
  await donor(id, 4);
  await donor(id, 0, 5);
  const placed = await api()
    .post(`/api/v1/projects/${id}/animal-placement`)
    .set(bearer(await as(world.users.rpmDhaka)))
    .set('Idempotency-Key', randomUUID())
    .send({});
  expect(placed.status).toBe(200);
  return id;
}

async function animal(projectId: string, type: string, number: number) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM animals WHERE project_id = $1 AND type = $2 AND number = $3`,
    [projectId, type, number],
  );
  return rows[0]!.id;
}

async function stateOf(animalId: string) {
  const { rows } = await h.db.query<{
    status: string;
    flow_state: string;
    assigned_volunteer_id: string | null;
    spot_union_id: string | null;
  }>(`SELECT status, flow_state, assigned_volunteer_id, spot_union_id FROM animals WHERE id = $1`, [
    animalId,
  ]);
  return rows[0]!;
}

const spot = () => ({
  districtId: world.dhaka.district,
  upazilaId: world.dhaka.upazila,
  unionId: world.dhaka.union,
});

const give = (s: Session, projectId: string, userId: string, animalIds: string[], at = spot()) =>
  api()
    .put(`/api/v1/projects/${projectId}/volunteers/${userId}/animals`)
    .set(bearer(s))
    .send({ animalIds, spot: at });
const deallocate = (s: Session, animalId: string, reason = 'the volunteer fell ill') =>
  api().post(`/api/v1/animals/${animalId}/deallocate`).set(bearer(s)).send({ reason });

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
  for (const name of ['first', 'second', 'idle'] as const) {
    const userId = await make('volunteer')('volunteer_general');
    await f.volunteer(h.db, world.dhaka, userId);
    if (name === 'first') first = userId;
    else if (name === 'second') second = userId;
    else idle = userId;
  }
});

afterAll(async () => {
  await h.close();
});

describe('giving animals to a volunteer', () => {
  it('gives two cows and three goats with the spot, warns of free shares, and tells the volunteer', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cows = [await animal(projectId, 'cow', 1), await animal(projectId, 'cow', 2)];
    const goats = [
      await animal(projectId, 'goat', 1),
      await animal(projectId, 'goat', 2),
      await animal(projectId, 'goat', 3),
    ];
    const res = await give(rpm, projectId, first, [...cows, ...goats]);
    expect(res.status).toBe(200);
    expect(res.body.data.animals).toHaveLength(5);
    expect(res.body.data.warnings).toEqual([
      { animalId: cows[1], type: 'cow', number: 2, free: 3 },
    ]);
    const cow = await stateOf(cows[0]!);
    expect(cow).toMatchObject({
      status: 'allocated',
      flow_state: 'animal_allocated',
      assigned_volunteer_id: await volunteerId(first),
      spot_union_id: world.dhaka.union,
    });

    const { rows: audits } = await h.db.query<{ old: object; new: object }>(
      `SELECT old, new FROM audit_log WHERE action = 'animal.allocate' AND entity_id = $1`,
      [cows[0]],
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]!.old).toMatchObject({ volunteerUserId: null, flowState: 'imported' });
    expect(audits[0]!.new).toMatchObject({
      volunteerUserId: first,
      flowState: 'animal_allocated',
      spot: spot(),
    });
    const { rows: notices } = await h.db.query<{ params: { quantity: number } }>(
      `SELECT params FROM notifications WHERE user_id = $1 AND template_key = 'animal_allocated'`,
      [first],
    );
    expect(notices.map((n) => n.params.quantity)).toContain(5);

    // the same request again changes nothing and tells nobody again
    const again = await give(rpm, projectId, first, [...cows, ...goats]);
    expect(again.status).toBe(200);
    const { rows: after } = await h.db.query(
      `SELECT 1 FROM audit_log WHERE action = 'animal.allocate' AND entity_id = $1`,
      [cows[0]],
    );
    expect(after).toHaveLength(1);

    // a fourth and a fifth goat would pass the four a volunteer may hold
    const more = await give(rpm, projectId, first, [
      await animal(projectId, 'goat', 4),
      await animal(projectId, 'goat', 5),
    ]);
    expect(more.status).toBe(409);
    expect(more.body.error.code).toBe('qurbani.goat_limit');
    expect((await stateOf(await animal(projectId, 'goat', 4))).assigned_volunteer_id).toBeNull();
  });

  it('refuses an animal of another volunteer until its allocation is cancelled', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    await give(rpm, projectId, first, [cow]);
    const taken = await give(rpm, projectId, second, [cow]);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('animal.already_allocated');

    const cancelled = await deallocate(rpm, cow);
    expect(cancelled.status).toBe(200);
    expect(await stateOf(cow)).toMatchObject({
      status: 'full',
      flow_state: 'imported',
      assigned_volunteer_id: null,
      spot_union_id: null,
    });
    const { rows } = await h.db.query<{ reason: string }>(
      `SELECT reason FROM audit_log WHERE action = 'animal.deallocate' AND entity_id = $1`,
      [cow],
    );
    expect(rows.map((r) => r.reason)).toEqual(['the volunteer fell ill']);
    expect((await give(rpm, projectId, second, [cow])).status).toBe(200);
  });

  it('refuses the whole request for an animal of another session or a spot that does not hold together', async () => {
    const projectId = await session();
    const other = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    const foreign = await give(rpm, projectId, first, [cow, await animal(other, 'cow', 1)]);
    expect(foreign.status).toBe(422);
    expect(foreign.body.error.code).toBe('qurbani.animal_outside');
    expect((await stateOf(cow)).assigned_volunteer_id).toBeNull();

    const mixed = await give(rpm, projectId, first, [cow], {
      ...spot(),
      unionId: world.rangpur.union,
    });
    expect(mixed.status).toBe(422);
    expect(mixed.body.error.code).toBe('qurbani.spot_invalid');
    expect((await stateOf(cow)).assigned_volunteer_id).toBeNull();
  });

  it("refuses a person who does not take part in the session, and one outside the official's area", async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    const unfit = await give(rpm, projectId, idle, [cow]);
    expect(unfit.status).toBe(422);
    expect(unfit.body.error.code).toBe('qurbani.volunteer_unfit');
    // a Rangpur volunteer of the session is outside the Dhaka RPM's area
    await takePart(projectId, world.users.rangpurVolunteer, world.rangpur.division);
    expect((await give(rpm, projectId, world.users.rangpurVolunteer, [cow])).status).toBe(404);
    expect((await stateOf(cow)).assigned_volunteer_id).toBeNull();
  });

  it('is refused to an official outside the session, the Finance Team and a volunteer', async () => {
    const projectId = await session();
    const cow = await animal(projectId, 'cow', 1);
    expect((await give(await as(world.users.outsider), projectId, first, [cow])).status).toBe(404);
    expect((await give(await as(world.users.rpmRangpur), projectId, first, [cow])).status).toBe(
      404,
    );
    expect((await give(await as(finance), projectId, first, [cow])).status).toBe(403);
    expect((await give(await as(first), projectId, first, [cow])).status).toBe(403);
    expect((await stateOf(cow)).assigned_volunteer_id).toBeNull();
  });
});

describe('cancelling an allocation', () => {
  it('sends a notified animal back to wait for its message and drops its photos, keeping the files', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    await give(rpm, projectId, first, [cow]);
    await h.db.query(`UPDATE animals SET flow_state = 'notified' WHERE id = $1`, [cow]);
    const fileId = randomUUID();
    await h.db.query(
      `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256,
                          project_id, uploaded_by, source)
       VALUES ($1, 'private', 'nas', $2, 'animal_photo', 'image/jpeg', 100, $3, $4, $5, 'camera')`,
      [fileId, `test/${fileId}`, 'a'.repeat(64), projectId, first],
    );
    await h.db.query(
      `INSERT INTO animal_photos (id, animal_id, kind, file_id) VALUES ($1, $2, 'animal', $3)`,
      [randomUUID(), cow, fileId],
    );
    const { rows: donors } = await h.db.query<{ donor_id: string }>(
      `SELECT donor_id FROM animal_shares WHERE animal_id = $1`,
      [cow],
    );
    await h.db.query(
      `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status)
       VALUES ($1, $2, $3, 'pre_notification', 'email', 'sent')`,
      [randomUUID(), donors[0]!.donor_id, cow],
    );

    expect((await deallocate(rpm, cow)).status).toBe(200);
    expect(await stateOf(cow)).toMatchObject({
      flow_state: 'imported',
      assigned_volunteer_id: null,
    });
    const photos = await h.db.query(`SELECT 1 FROM animal_photos WHERE animal_id = $1`, [cow]);
    expect(photos.rows).toEqual([]);
    const files = await h.db.query(`SELECT 1 FROM files WHERE id = $1`, [fileId]);
    expect(files.rows).toHaveLength(1);
    // the message sent before stays as a row and waits to be sent again with the next volunteer
    const messages = await h.db.query<{ status: string; sent_at: Date | null }>(
      `SELECT status, sent_at FROM donor_messages WHERE animal_id = $1`,
      [cow],
    );
    expect(messages.rows).toEqual([{ status: 'queued', sent_at: null }]);
  });

  it('is refused once the photos have gone, for an animal no one holds, and to a Project Executive', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    const free = await deallocate(rpm, cow);
    expect(free.status).toBe(409);
    expect(free.body.error.code).toBe('qurbani.not_allocated');
    await give(rpm, projectId, first, [cow]);
    expect((await deallocate(await as(world.users.executive), cow)).status).toBe(403);
    await h.db.query(`UPDATE animals SET flow_state = 'photos_sent' WHERE id = $1`, [cow]);
    const sent = await deallocate(rpm, cow);
    expect(sent.status).toBe(409);
    expect(sent.body.error.code).toBe('qurbani.photos_sent');
    expect((await deallocate(rpm, cow, '')).status).toBe(422);
  });
});

describe('after a cancel', () => {
  it('keeps a cow whose donors were told closed to later donors', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 2);
    await give(rpm, projectId, first, [cow]);
    await h.db.query(`UPDATE animals SET flow_state = 'notified' WHERE id = $1`, [cow]);
    const { rows } = await h.db.query<{ donor_id: string }>(
      `SELECT donor_id FROM animal_shares WHERE animal_id = $1`,
      [cow],
    );
    await h.db.query(
      `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status, sent_at)
       VALUES ($1, $2, $3, 'pre_notification', 'email', 'sent', now())`,
      [randomUUID(), rows[0]!.donor_id, cow],
    );
    expect((await deallocate(rpm, cow)).status).toBe(200);

    await donor(projectId, 3);
    const placed = await api()
      .post(`/api/v1/projects/${projectId}/animal-placement`)
      .set(bearer(rpm))
      .set('Idempotency-Key', randomUUID())
      .send({});
    expect(placed.status).toBe(200);
    const shares = await h.db.query<{ taken: number }>(
      `SELECT sum(shares)::int AS taken FROM animal_shares WHERE animal_id = $1`,
      [cow],
    );
    expect(shares.rows[0]!.taken).toBe(4);
    expect(await animal(projectId, 'cow', 3)).toBeTruthy();
  });

  it("is refused for a volunteer outside the official's area", async () => {
    const projectId = await session();
    await takePart(projectId, world.users.rangpurVolunteer, world.rangpur.division);
    const cow = await animal(projectId, 'cow', 1);
    await h.db.query(
      `UPDATE animals SET assigned_volunteer_id = $2, status = 'allocated',
                          flow_state = 'animal_allocated'
       WHERE id = $1`,
      [cow, await volunteerId(world.users.rangpurVolunteer)],
    );
    expect((await deallocate(await as(world.users.rpmDhaka), cow)).status).toBe(404);
    expect((await stateOf(cow)).assigned_volunteer_id).not.toBeNull();
  });

  it('refuses another spot for an animal the volunteer already holds', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const cow = await animal(projectId, 'cow', 1);
    await give(rpm, projectId, first, [cow]);
    const other = await f.locationTree(h.db);
    const moved = await give(rpm, projectId, first, [cow], {
      districtId: other.district,
      upazilaId: other.upazila,
      unionId: other.union,
    });
    expect(moved.status).toBe(409);
    expect(moved.body.error.code).toBe('qurbani.spot_differs');
    expect((await stateOf(cow)).spot_union_id).toBe(world.dhaka.union);
  });
});

describe("a volunteer's animals", () => {
  it('shows the office the animals of one volunteer and the volunteer only their own, without donors', async () => {
    const projectId = await session();
    const rpm = await as(world.users.rpmDhaka);
    const mine = await animal(projectId, 'cow', 2);
    const theirs = await animal(projectId, 'cow', 1);
    await give(rpm, projectId, first, [mine, await animal(projectId, 'goat', 1)]);
    await give(rpm, projectId, second, [theirs]);

    const office = await api()
      .get(`/api/v1/projects/${projectId}/volunteers/${first}/animals`)
      .set(bearer(rpm));
    expect(office.status).toBe(200);
    expect(office.body.data.map((a: { id: string }) => a.id)).toContain(mine);
    expect(office.body.data[0].shares[0]).toHaveProperty('name');

    const me = await as(first);
    const own = await api().get(`/api/v1/me/projects/${projectId}/animals`).set(bearer(me));
    expect(own.status).toBe(200);
    expect(own.body.data.map((a: { id: string }) => a.id).sort()).toEqual(
      [mine, await animal(projectId, 'goat', 1)].sort(),
    );
    const cow = own.body.data.find((a: { id: string }) => a.id === mine);
    expect(cow).toMatchObject({
      type: 'cow',
      number: 2,
      taken: 4,
      spot: { union: { id: world.dhaka.union } },
      missingPhotos: ['animal', 'meat', 'packet'],
    });
    expect(JSON.stringify(own.body)).not.toContain('Donor ');

    // the office's list of another volunteer is no volunteer's to read
    const refused = await api()
      .get(`/api/v1/projects/${projectId}/volunteers/${second}/animals`)
      .set(bearer(me));
    expect(refused.status).toBe(403);
    // a volunteer of another session finds no such session of theirs; one on none is refused earlier
    const elsewhere = await api()
      .get(`/api/v1/me/projects/${projectId}/animals`)
      .set(bearer(await as(world.users.general)));
    expect(elsewhere.status).toBe(404);
    const nowhere = await api()
      .get(`/api/v1/me/projects/${projectId}/animals`)
      .set(bearer(await as(idle)));
    expect(nowhere.status).toBe(403);
  });
});
