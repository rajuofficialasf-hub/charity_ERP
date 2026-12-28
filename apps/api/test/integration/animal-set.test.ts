import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jpeg } from '../support/images.js';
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

// The animals a volunteer holds on a Qurbani session, as the phone keeps them for the photos taken
// without network: each with its number, shares, spot and the photos still to take, never a donor.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let first: string;
let second: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

async function volunteerId(userId: string) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM volunteers WHERE user_id = $1`,
    [userId],
  );
  return rows[0]!.id;
}

async function takePart(projectId: string, userId: string) {
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set,
                                     assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', $5, 'accepted')`,
    [
      randomUUID(),
      projectId,
      await volunteerId(userId),
      world.dhaka.division,
      world.users.rpmDhaka,
    ],
  );
}

let order = 0;
async function donor(
  projectId: string,
  contact: { email?: string; mobile?: string },
  cowShares: number,
  goats = 0,
) {
  order += 1;
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO donors (id, project_id, source, name, email, mobile, amount, cow_shares, goat_count,
                         approval_status, created_at)
     VALUES ($1, $2, 'manual', $3, $4, $5, 14000, $6, $7, 'approved',
             now() + make_interval(secs => $8))`,
    [
      id,
      projectId,
      `Donor ${order}`,
      contact.email ?? null,
      contact.mobile ?? null,
      cowShares,
      goats,
      order,
    ],
  );
  return id;
}

const place = async (projectId: string) =>
  expect(
    (
      await api()
        .post(`/api/v1/projects/${projectId}/animal-placement`)
        .set(bearer(await as(world.users.rpmDhaka)))
        .set('Idempotency-Key', randomUUID())
        .send({})
    ).status,
  ).toBe(200);

const spot = () => ({
  districtId: world.dhaka.district,
  upazilaId: world.dhaka.upazila,
  unionId: world.dhaka.union,
});

/**
 * A session whose cow 1 holds two donors with an email (the first also with a mobile) and whose
 * goat 1 belongs to a donor with neither; both are given to the first volunteer. Goat 2 is not given.
 */
async function session() {
  const { id } = await f.project(h.db, { status: 'active', program_id: world.a1.program });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  // an RPM of another region on the same session
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.rangpur.division, world.users.rpmRangpur],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, '{}')`,
    [randomUUID(), id],
  );
  await takePart(id, first);
  await takePart(id, second);
  const withBoth = await donor(id, { email: `a${order}@example.org`, mobile: '01711000001' }, 4);
  const withEmail = await donor(id, { email: `b${order}@example.org` }, 3);
  const without = await donor(id, {}, 0, 1);
  await donor(id, {}, 0, 1);
  await place(id);
  const cow = await animal(id, 'cow', 1);
  const goat = await animal(id, 'goat', 1);
  const given = await api()
    .put(`/api/v1/projects/${id}/volunteers/${first}/animals`)
    .set(bearer(await as(world.users.rpmDhaka)))
    .send({ animalIds: [cow, goat], spot: spot() });
  expect(given.status).toBe(200);
  return { projectId: id, cow, goat, withBoth, withEmail, without };
}

async function animal(projectId: string, type: string, number: number) {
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
  first = await make('volunteer')('volunteer_general');
  second = await make('volunteer')('volunteer_general');
  for (const userId of [first, second]) await f.volunteer(h.db, world.dhaka, userId);
});

afterAll(async () => {
  await h.close();
});

let fill = 0;
/** Uploads a photo of an animal under one of its slots; the finalize, or the refusal of the start. */
async function upload(
  s: Session,
  animalId: string,
  slot: string,
  over: Record<string, unknown> = {},
  finalize = true,
) {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill, head.length);
  const created = await api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'animal_photo',
      entityType: 'animal',
      entityId: animalId,
      slot,
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'camera',
      ...over,
    });
  if (created.status !== 201) return { res: created, finish: async () => created };
  const id = created.body.data.id as string;
  const part = await api()
    .put(`/api/v1/upload-sessions/${id}/parts/1`)
    .set(bearer(s))
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(part.status).toBe(200);
  const finish = () => api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));
  return { res: finalize ? await finish() : created, finish };
}
const added = async (s: Session, animalId: string, slot: string, over = {}) => {
  const { res } = await upload(s, animalId, slot, over);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
};

const snapshot = async (userId: string) => {
  const res = await api()
    .get('/api/v1/sync/snapshot')
    .set(bearer(await as(userId)));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data as { animals: { projectId: string; animals: Record<string, unknown>[] }[] };
};

describe('the animals on the phone', () => {
  it('carries the animals of their volunteer with the spot and the photos still to take, and no donor', async () => {
    const s = await session();
    const data = await snapshot(first);
    const set = data.animals.find((a) => a.projectId === s.projectId);
    expect(set?.animals).toEqual([
      expect.objectContaining({
        animalId: s.cow,
        type: 'cow',
        number: 1,
        totalShares: 7,
        taken: 7,
        photos: [],
        missingPhotos: ['animal', 'meat', 'packet'],
        photosSent: false,
      }),
      expect.objectContaining({ animalId: s.goat, type: 'goat', number: 1, totalShares: 1 }),
    ]);
    expect(set!.animals[0]!.spot).toMatchObject({
      district: { id: world.dhaka.district },
      upazila: { id: world.dhaka.upazila },
      union: { id: world.dhaka.union },
    });
    const json = JSON.stringify(data.animals);
    for (const word of ['Donor ', '@example.org', '01711000001', '14000', 'donor', 'amount'])
      expect(json).not.toContain(word);
  });

  it('carries nothing for another volunteer of the session, nor for an official', async () => {
    const s = await session();
    expect(
      (await snapshot(second)).animals.find((a) => a.projectId === s.projectId),
    ).toBeUndefined();
    expect((await snapshot(world.users.rpmDhaka)).animals).toEqual([]);
  });

  it('names the photos the server holds, and an animal whose photos went to the donors', async () => {
    const s = await session();
    const mine = await as(first);
    await added(mine, s.cow, 'meat');
    let cow = (await snapshot(first)).animals
      .find((a) => a.projectId === s.projectId)!
      .animals.find((a) => a.animalId === s.cow)!;
    expect(cow).toMatchObject({ photos: ['meat'], missingPhotos: ['animal', 'packet'] });
    await h.db.query(`UPDATE animals SET flow_state = 'photos_sent' WHERE id = $1`, [s.cow]);
    cow = (await snapshot(first)).animals
      .find((a) => a.projectId === s.projectId)!
      .animals.find((a) => a.animalId === s.cow)!;
    expect(cow.photosSent).toBe(true);
  });

  it('names an animal whose photo email was pressed as sent, before its step moved', async () => {
    const s = await session();
    await h.db.query(
      `INSERT INTO donor_messages (id, donor_id, animal_id, kind, channel, status)
       VALUES ($1, $2, $3, 'animal_photos', 'email', 'queued')`,
      [randomUUID(), s.withBoth, s.cow],
    );
    const cow = (await snapshot(first)).animals
      .find((a) => a.projectId === s.projectId)!
      .animals.find((a) => a.animalId === s.cow)!;
    expect(cow.photosSent).toBe(true);
  });
});
