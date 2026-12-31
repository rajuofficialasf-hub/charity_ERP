import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DeliveryError,
  type EmailAdapter,
  type EmailMessage,
  StubSmsAdapter,
} from '../../src/notifications/adapters.js';
import { thumbnailKey } from '../../src/jobs/file-process.js';
import { NotificationDelivery } from '../../src/notifications/delivery.js';
import { knownBucket } from '../../src/storage/index.js';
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

// The three photos of a Qurbani animal: added by its volunteer from the camera or replaced by an
// official of the region from a file, checked by the office, emailed to its donors with the photos
// attached in one press, and waited for by the close of the session.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let first: string;
let second: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const quiet = pino({ level: 'silent' });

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

const send = (s: Session, projectId: string, animalIds: string[], key = randomUUID()) =>
  api()
    .post(`/api/v1/projects/${projectId}/donor-messages`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send({ kind: 'pre_notification', animalIds });

interface MessageRow {
  id: string;
  donor_id: string;
  channel: string;
  status: string;
  outbound_message_id: string | null;
}
/** A delivery whose emails land in a list, and whose SMS is the stub. */
function delivery(email: EmailAdapter) {
  const c = h.container;
  return new NotificationDelivery(
    c.prisma,
    email,
    new StubSmsAdapter('dry_run', quiet),
    c.jobs,
    c.notifications,
    c.clock,
    quiet,
    600,
    undefined,
    c.storage,
  );
}
const recording = () => {
  const sent: EmailMessage[] = [];
  return {
    sent,
    adapter: {
      send: async (m: EmailMessage) => (sent.push(m), { providerMessageId: randomUUID() }),
    },
  };
};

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

const photosOf = async (animalId: string) =>
  (
    await h.db.query<{ kind: string; file_id: string }>(
      `SELECT kind, file_id FROM animal_photos WHERE animal_id = $1 ORDER BY kind`,
      [animalId],
    )
  ).rows;

/** The animal's photos cleared by the scan, with the thumbnails the processing would write. */
async function processed(animalId: string) {
  const { rows } = await h.db.query<{ id: string; bucket: string; object_key: string }>(
    `UPDATE files SET virus_scan = 'clean'
      WHERE id IN (SELECT file_id FROM animal_photos WHERE animal_id = $1)
      RETURNING id, bucket, object_key`,
    [animalId],
  );
  for (const r of rows) {
    const thumb = Buffer.from(`thumbnail of ${r.id}`);
    await h.container.storage.put(
      knownBucket(r.bucket),
      thumbnailKey(r.object_key, r.id, 'm'),
      Readable.from([thumb]),
      { contentType: 'image/jpeg', size: thumb.length },
    );
  }
}

/** The photo files the office checked: the animals' photos now, unless named. */
const checkedPhotos = async (animalIds: string[]) =>
  (
    await h.db.query<{ file_id: string }>(
      `SELECT file_id FROM animal_photos WHERE animal_id = ANY($1::uuid[])`,
      [animalIds],
    )
  ).rows.map((r) => r.file_id);
const sendPhotos = async (
  s: Session,
  projectId: string,
  animalIds: string[],
  fileIds?: string[],
) => {
  const checked = fileIds ?? (await checkedPhotos(animalIds));
  return api()
    .post(`/api/v1/projects/${projectId}/donor-messages`)
    .set(bearer(s))
    .set('Idempotency-Key', randomUUID())
    .send({ kind: 'animal_photos', animalIds, fileIds: checked.length ? checked : [randomUUID()] });
};

const photoMessages = async (animalId: string) =>
  (
    await h.db.query<MessageRow & { attachments: { fileId: string; name: string }[] }>(
      `SELECT m.id, m.donor_id, m.channel, m.status, m.outbound_message_id, o.attachments
         FROM donor_messages m LEFT JOIN outbound_messages o ON o.id = m.outbound_message_id
        WHERE m.animal_id = $1 AND m.kind = 'animal_photos' ORDER BY m.donor_id`,
      [animalId],
    )
  ).rows;

describe('adding the photos', () => {
  it('takes the three photos of its volunteer from the camera, one per kind, and lists them for the office', async () => {
    const s = await session();
    const mine = await as(first);
    const ids = [];
    for (const slot of ['animal', 'meat', 'packet']) ids.push(await added(mine, s.cow, slot));
    expect((await photosOf(s.cow)).map((p) => p.kind)).toEqual(['animal', 'meat', 'packet']);
    const listed = await api()
      .get(`/api/v1/animals/${s.cow}/photos`)
      .set(bearer(await as(world.users.rpmDhaka)));
    expect(listed.status).toBe(200);
    expect(listed.body.data).toMatchObject({ missing: [], sent: false });
    expect(listed.body.data.photos.map((p: { fileId: string }) => p.fileId)).toEqual(ids);
    const { rows } = await h.db.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'animal.photo.%'`,
      [s.cow],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'animal.photo.add',
      'animal.photo.add',
      'animal.photo.add',
    ]);
  });

  it('refuses another volunteer, a slot of its own making, and its volunteer from the gallery', async () => {
    const s = await session();
    const other = await upload(await as(second), s.cow, 'animal');
    expect(other.res.status).toBe(404);
    const slot = await upload(await as(first), s.cow, 'face');
    expect(slot.res.status).toBe(422);
    const gallery = await upload(await as(first), s.cow, 'animal', { source: 'gallery' });
    expect(gallery.res.status).toBe(422);
    expect(gallery.res.body.error.code).toBe('file.source_not_allowed');
    // an animal no one holds takes no photo
    const goat2 = await animal(s.projectId, 'goat', 2);
    const free = await upload(await as(world.users.rpmDhaka), goat2, 'animal');
    expect(free.res.status).toBe(409);
    expect(await photosOf(s.cow)).toEqual([]);
  });

  it('replaces a photo before the email, also from a file by the RPM of the region', async () => {
    const s = await session();
    const firstPhoto = await added(await as(first), s.cow, 'meat');
    const again = await added(await as(first), s.cow, 'meat');
    const byRpm = await added(await as(world.users.rpmDhaka), s.cow, 'meat', { source: 'gallery' });
    expect(new Set([firstPhoto, again, byRpm]).size).toBe(3);
    expect(await photosOf(s.cow)).toEqual([{ kind: 'meat', file_id: byRpm }]);
    const { rows } = await h.db.query<{ old: { fileId: string } }>(
      `SELECT old FROM audit_log WHERE entity_id = $1 AND action = 'animal.photo.replace'
        ORDER BY created_at`,
      [s.cow],
    );
    expect(rows.map((r) => r.old.fileId)).toEqual([firstPhoto, again]);
  });

  it('refuses an official of another region on the photos, the list and the photo email', async () => {
    const s = await session();
    const rangpur = await as(world.users.rpmRangpur);
    expect((await upload(rangpur, s.cow, 'animal')).res.status).toBe(404);
    expect((await api().get(`/api/v1/animals/${s.cow}/photos`).set(bearer(rangpur))).status).toBe(
      404,
    );
    expect((await sendPhotos(rangpur, s.projectId, [s.cow])).status).toBe(404);
  });
});

describe('the photo email', () => {
  it('waits for the pre-notification, all three photos and a clean scan', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const mine = await as(first);
    await added(mine, s.cow, 'animal');
    await added(mine, s.cow, 'meat');
    const early = await sendPhotos(rpm, s.projectId, [s.cow]);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('qurbani.not_notified');
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const short = await sendPhotos(rpm, s.projectId, [s.cow]);
    expect(short.status).toBe(409);
    expect(short.body.error.code).toBe('qurbani.photos_missing');
    expect(short.body.error.details.map((d: { path: string }) => d.path)).toEqual([
      `${s.cow}.animal`,
      `${s.cow}.meat`,
      `${s.cow}.packet`,
    ]);
    await added(mine, s.cow, 'packet');
    // in, but not yet cleared by the scan
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).body.error.code).toBe(
      'qurbani.photos_missing',
    );
    expect(await photoMessages(s.cow)).toEqual([]);
  });

  it('refuses a photo replaced after the office checked it', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const mine = await as(first);
    for (const slot of ['animal', 'meat', 'packet']) await added(mine, s.cow, slot);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const checked = await checkedPhotos([s.cow]);
    await added(mine, s.cow, 'packet');
    await processed(s.cow);
    const res = await sendPhotos(rpm, s.projectId, [s.cow], checked);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('qurbani.photos_changed');
    expect(await photoMessages(s.cow)).toEqual([]);
    // checked again, they go
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).status).toBe(200);
  });

  it('emails each donor with an email the three photos attached, and then holds the photos', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const mine = await as(first);
    for (const slot of ['animal', 'meat', 'packet']) await added(mine, s.cow, slot);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    await processed(s.cow);
    // an upload started before the press arrives after it
    const late = await upload(mine, s.cow, 'meat', {}, false);
    const res = await sendPhotos(rpm, s.projectId, [s.cow]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({ animals: 1, queued: 2, noAddress: 0 });
    const pinned = (await photosOf(s.cow)).map((p) => p.file_id);
    const rows = await photoMessages(s.cow);
    expect(rows.map((r) => [r.channel, r.status])).toEqual([
      ['email', 'queued'],
      ['email', 'queued'],
    ]);
    for (const r of rows)
      expect(r.attachments.map((a) => a.fileId).sort()).toEqual([...pinned].sort());
    const { rows: state } = await h.db.query<{ flow_state: string }>(
      `SELECT flow_state FROM animals WHERE id = $1`,
      [s.cow],
    );
    expect(state[0]!.flow_state).toBe('photos_sent');

    const finished = await late.finish();
    expect(finished.status).toBe(409);
    expect(finished.body.error.code).toBe('qurbani.photos_sent');
    expect((await upload(mine, s.cow, 'animal')).res.status).toBe(409);
    expect((await photosOf(s.cow)).map((p) => p.file_id)).toEqual(pinned);
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).body.error.code).toBe(
      'qurbani.photos_already_sent',
    );

    const mail = recording();
    for (const r of rows)
      await delivery(mail.adapter).deliver({ messageId: r.outbound_message_id! });
    expect(mail.sent).toHaveLength(2);
    for (const m of mail.sent) {
      expect(m.attachments?.map((a) => a.filename)).toEqual([
        'cow-1-animal.jpg',
        'cow-1-meat.jpg',
        'cow-1-packet.jpg',
      ]);
      expect(m.attachments?.[0]?.content.toString()).toMatch(/^thumbnail of /);
    }
    expect((await photoMessages(s.cow)).map((r) => r.status)).toEqual(['sent', 'sent']);
  });

  it('sends a failed photo email again with the same pinned photos', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const mine = await as(first);
    for (const slot of ['animal', 'meat', 'packet']) await added(mine, s.cow, slot);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    await processed(s.cow);
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).status).toBe(200);
    const [row] = await photoMessages(s.cow);
    const failing = {
      send: async () => {
        throw new DeliveryError('permanent', 'mailbox unavailable');
      },
    };
    expect(await delivery(failing).deliver({ messageId: row!.outbound_message_id! })).toBe(
      'failed',
    );
    const resend = await api()
      .post(`/api/v1/donor-messages/${row!.id}/resend`)
      .set(bearer(rpm))
      .send({});
    expect(resend.status).toBe(200);
    const [after] = (await photoMessages(s.cow)).filter((r) => r.id === row!.id);
    expect(after!.outbound_message_id).not.toBe(row!.outbound_message_id);
    expect(after!.attachments).toEqual(row!.attachments);
  });
});

/** A session closing under these close guards alone. */
async function closingUnder(projectId: string, guards: string[]) {
  const definition = (
    await h.db.query<{ definition: Record<string, unknown> }>(
      `SELECT w.definition FROM projects p JOIN workflow_definitions w ON w.id = p.workflow_definition_id
        WHERE p.id = $1`,
      [projectId],
    )
  ).rows[0]!.definition;
  await h.db.query(`UPDATE projects SET status = 'closing', workflow_snapshot = $2 WHERE id = $1`, [
    projectId,
    JSON.stringify({ ...definition, project_close_guards: guards }),
  ]);
}

/** The Program Manager's close of a session. */
async function close(projectId: string) {
  const pm = await as(world.users.pm);
  const etag = (await api().get(`/api/v1/projects/${projectId}`).set(bearer(pm))).headers
    .etag as string;
  return api()
    .post(`/api/v1/projects/${projectId}/close`)
    .set(bearer(pm))
    .set('If-Match', etag)
    .send({ reason: 'the season is over' });
}

interface RefusalLine {
  path: string;
  code: string;
  params?: Record<string, string | number>;
}
/** The lines of a refused close that follow one guard's own line: what that guard names. */
const namedBy = (body: { error: { details: RefusalLine[] } }, guard: string) => {
  const lines = body.error.details;
  const at = lines.findIndex((d) => d.path === guard);
  const next = lines.findIndex((d, i) => i > at && d.path.includes('.'));
  return lines.slice(at + 1, next === -1 ? undefined : next);
};
const guardLine = (body: { error: { details: RefusalLine[] } }, guard: string) =>
  body.error.details.find((d) => d.path === guard);

describe('the close of the session', () => {
  it('is refused while an animal with donors lacks a photo, naming it', async () => {
    const s = await session();
    for (const slot of ['animal', 'meat', 'packet']) await added(await as(first), s.cow, slot);
    await closingUnder(s.projectId, ['animal_photos.complete']);
    const refused = await close(s.projectId);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error.code).toBe('workflow.guard.template_project_close_guards');
    // the goat of a donor still lacks its photos; goat 2 holds a donor too
    const goat2 = await animal(s.projectId, 'goat', 2);
    expect(guardLine(refused.body, 'animal_photos.complete')).toMatchObject({
      code: 'workflow.guard.animal_photos_complete',
      params: { count: '2' },
    });
    expect(namedBy(refused.body, 'animal_photos.complete')).toEqual([
      expect.objectContaining({
        path: s.goat,
        code: 'workflow.guard.animal_photo_missing',
        params: { type: 'goat', number: '1', given: 'yes' },
      }),
      expect.objectContaining({
        path: goat2,
        params: { type: 'goat', number: '2', given: 'no' },
      }),
    ]);
  });

  it('names the animals and the donors it waits for in one refusal', async () => {
    const s = await session();
    await closingUnder(s.projectId, ['animal_photos.complete', 'donor_photos.accounted']);
    const refused = await close(s.projectId);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error.details.filter((d: RefusalLine) => d.path.includes('.'))).toEqual([
      expect.objectContaining({ path: 'animal_photos.complete', params: { count: '3' } }),
      expect.objectContaining({ path: 'donor_photos.accounted', params: { count: '4' } }),
    ]);
    expect(
      namedBy(refused.body, 'animal_photos.complete').map((d) => [
        d.params!.type,
        d.params!.number,
      ]),
    ).toEqual([
      ['cow', '1'],
      ['goat', '1'],
      ['goat', '2'],
    ]);
    const donors = namedBy(refused.body, 'donor_photos.accounted');
    expect(donors.map((d) => d.code)).toEqual(Array(4).fill('workflow.guard.donor_photo_missing'));
    expect(donors.map((d) => d.params!.name).every((n) => String(n).startsWith('Donor '))).toBe(
      true,
    );
  });

  it('names at most fifty animals beside the whole count', async () => {
    const s = await session();
    for (let n = 100; n < 151; n += 1) {
      const id = randomUUID();
      await h.db.query(
        `INSERT INTO animals (id, project_id, type, number, total_shares) VALUES ($1, $2, 'goat', $3, 1)`,
        [id, s.projectId, n],
      );
      await h.db.query(
        `INSERT INTO animal_shares (id, animal_id, donor_id, shares) VALUES ($1, $2, $3, 1)`,
        [randomUUID(), id, s.without],
      );
    }
    await closingUnder(s.projectId, ['animal_photos.complete']);
    const refused = await close(s.projectId);
    expect(refused.status).toBe(409);
    expect(guardLine(refused.body, 'animal_photos.complete')!.params).toEqual({ count: '54' });
    expect(namedBy(refused.body, 'animal_photos.complete')).toHaveLength(50);
  });
});

describe('the work that finishes a closing session', () => {
  it('sends the photo email and sends it again, never the advance notice', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    for (const slot of ['animal', 'meat', 'packet']) await added(await as(first), s.cow, slot);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    await processed(s.cow);
    await h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [s.projectId]);

    // the goat was never told in advance, and the session no longer tells anyone
    const notice = await send(rpm, s.projectId, [s.goat]);
    expect(notice.status).toBe(409);
    expect(notice.body.error.code).toBe('project.read_only');

    const photos = await sendPhotos(rpm, s.projectId, [s.cow]);
    expect(photos.status, JSON.stringify(photos.body)).toBe(200);
    const [row] = await photoMessages(s.cow);
    const failing = {
      send: async () => {
        throw new DeliveryError('permanent', 'mailbox unavailable');
      },
    };
    expect(await delivery(failing).deliver({ messageId: row!.outbound_message_id! })).toBe(
      'failed',
    );
    const resend = () =>
      api().post(`/api/v1/donor-messages/${row!.id}/resend`).set(bearer(rpm)).send({});
    expect((await resend()).status).toBe(200);

    // a failed advance notice is not sent again once closing started
    const [notice1] = (
      await h.db.query<MessageRow>(
        `SELECT id, donor_id, channel, status, outbound_message_id FROM donor_messages
          WHERE animal_id = $1 AND kind = 'pre_notification' AND channel = 'email' LIMIT 1`,
        [s.cow],
      )
    ).rows;
    await h.db.query(`UPDATE donor_messages SET status = 'failed' WHERE id = $1`, [notice1!.id]);
    const noticeAgain = await api()
      .post(`/api/v1/donor-messages/${notice1!.id}/resend`)
      .set(bearer(rpm))
      .send({});
    expect(noticeAgain.status).toBe(409);
    expect(noticeAgain.body.error.code).toBe('project.read_only');

    // a closed session takes none of them, before any other check
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [s.projectId]);
    const closedResend = await resend();
    expect(closedResend.status).toBe(409);
    expect(closedResend.body.error.code).toBe('project.read_only');
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).status).toBe(409);
    expect((await send(rpm, s.projectId, [s.goat])).status).toBe(409);
  });
});

describe("a donor's photo comment and the close", () => {
  const onlyGuard = (projectId: string, guard: string) => closingUnder(projectId, [guard]);
  /** Every donor of the session, the not given goat's too. */
  const donorsOf = async (projectId: string) =>
    (
      await h.db.query<{ id: string }>(`SELECT id FROM donors WHERE project_id = $1`, [projectId])
    ).rows.map((r) => r.id);
  const versionOf = async (s: Session, projectId: string, donorId: string) => {
    const res = await api()
      .get(`/api/v1/projects/${projectId}/donors`)
      .query({ limit: 100 })
      .set(bearer(s));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.data as { id: string; version: string }[]).find((d) => d.id === donorId)!
      .version;
  };
  const note = (s: Session, donorId: string, version: string, text: string) =>
    api()
      .put(`/api/v1/donors/${donorId}/photo-note`)
      .set(bearer(s))
      .set('If-Match', version)
      .send({ text });
  const noted = async (s: Session, projectId: string, donorId: string, text: string) => {
    const res = await note(s, donorId, await versionOf(s, projectId, donorId), text);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res;
  };
  /** The cow's photos taken, told in advance and emailed; each email then delivered by `mail`. */
  async function cowEmailed(s: Awaited<ReturnType<typeof session>>, mail: EmailAdapter[]) {
    const rpm = await as(world.users.rpmDhaka);
    for (const slot of ['animal', 'meat', 'packet']) await added(await as(first), s.cow, slot);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    await processed(s.cow);
    expect((await sendPhotos(rpm, s.projectId, [s.cow])).status).toBe(200);
    const rows = await photoMessages(s.cow);
    for (const [i, r] of rows.entries())
      await delivery(mail[i] ?? mail[0]!).deliver({ messageId: r.outbound_message_id! });
    return rows;
  }
  const failing: EmailAdapter = {
    send: async () => {
      throw new DeliveryError('permanent', 'mailbox unavailable');
    },
  };

  it('is refused while a donor has neither the photo email nor a comment, naming them', async () => {
    const s = await session();
    await onlyGuard(s.projectId, 'donor_photos.accounted');
    const all = await donorsOf(s.projectId);
    const refused = await close(s.projectId);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error.code).toBe('workflow.guard.template_project_close_guards');
    expect(guardLine(refused.body, 'donor_photos.accounted')!.params).toEqual({ count: '4' });
    expect(
      namedBy(refused.body, 'donor_photos.accounted')
        .map((d) => d.path)
        .sort(),
    ).toEqual([...all].sort());

    // the cow's two donors receive the email, sent while the session was still at work; the
    // goats' two donors never get one
    await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [s.projectId]);
    await cowEmailed(s, [recording().adapter]);
    await h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [s.projectId]);
    const goats = all.filter((id) => id !== s.withBoth && id !== s.withEmail);
    const still = await close(s.projectId);
    expect(still.status).toBe(409);
    expect(guardLine(still.body, 'donor_photos.accounted')!.params).toEqual({ count: '2' });
    expect(
      namedBy(still.body, 'donor_photos.accounted')
        .map((d) => d.path)
        .sort(),
    ).toEqual(goats.sort());

    const rpm = await as(world.users.rpmDhaka);
    for (const id of goats) await noted(rpm, s.projectId, id, 'ইমেইল ঠিকানা নেই');
    expect((await close(s.projectId)).status).toBe(200);
  });

  it('still waits for the donors when the donors and animals component is switched off', async () => {
    const s = await session();
    await onlyGuard(s.projectId, 'donor_photos.accounted');
    // the guard reads the donors the session holds, not whether the component is on
    await h.db.query(
      `UPDATE project_components SET enabled = false
        WHERE project_id = $1 AND component_key = 'donors_animals'`,
      [s.projectId],
    );
    const refused = await close(s.projectId);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(guardLine(refused.body, 'donor_photos.accounted')!.params).toEqual({ count: '4' });
  });

  it('lists the donors the close waits for, each with where they stand with the photos', async () => {
    const s = await session();
    const rows = await cowEmailed(s, [recording().adapter, failing]);
    const [sent, failed] = [rows[0]!.donor_id, rows[1]!.donor_id];
    const rpm = await as(world.users.rpmDhaka);
    await noted(rpm, s.projectId, s.without, 'ইমেইল ঠিকানা নেই');
    const loose = (await donorsOf(s.projectId)).find(
      (id) => ![s.withBoth, s.withEmail, s.without].some((d) => d === id),
    )!;
    const list = async (photoPending?: 'yes' | 'no') => {
      const res = await api()
        .get(`/api/v1/projects/${s.projectId}/donors`)
        .query({ limit: 100, ...(photoPending ? { photoPending } : {}) })
        .set(bearer(rpm));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.data as { id: string; photoState: string | null }[];
    };
    const states = Object.fromEntries((await list()).map((d) => [d.id, d.photoState]));
    expect(states).toEqual({
      [sent]: 'sent',
      [failed]: 'pending',
      [s.without]: 'noted',
      [loose]: 'pending',
    });
    expect((await list('yes')).map((d) => d.id).sort()).toEqual([failed, loose].sort());
    expect((await list('no')).map((d) => d.id).sort()).toEqual([sent, s.without].sort());
  });

  it('keeps a donor whose photo email failed until a comment is written, and asks no cancelled donor', async () => {
    const s = await session();
    const rows = await cowEmailed(s, [recording().adapter, failing]);
    const failed = rows[1]!.donor_id;
    expect((await photoMessages(s.cow)).find((r) => r.donor_id === failed)!.status).toBe('failed');
    const rpm = await as(world.users.rpmDhaka);
    // the donor of the goat given to no one is cancelled, and the other goat's donor noted
    const all = await donorsOf(s.projectId);
    const loose = all.find((id) => ![s.withBoth, s.withEmail, s.without].some((d) => d === id))!;
    const cancelled = await api()
      .post(`/api/v1/donors/${loose}/cancel`)
      .set(bearer(rpm))
      .send({ reason: 'paid twice by mistake' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    // the comments are written while the session closes
    await onlyGuard(s.projectId, 'donor_photos.accounted');
    await noted(rpm, s.projectId, s.without, 'ইমেইল ঠিকানা নেই');

    const refused = await close(s.projectId);
    expect(refused.status).toBe(409);
    expect(namedBy(refused.body, 'donor_photos.accounted').map((d) => d.path)).toEqual([failed]);
    await noted(rpm, s.projectId, failed, 'মেইলবক্স ইমেইল নিচ্ছে না');
    expect((await close(s.projectId)).status).toBe(200);
  });

  it('writes and changes the comment under its version, audited, and shows it on the list', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const first = await versionOf(rpm, s.projectId, s.without);
    const written = await note(rpm, s.without, first, 'ইমেইল ঠিকানা নেই');
    expect(written.status, JSON.stringify(written.body)).toBe(200);
    expect(written.body.data.photoNote).toMatchObject({ text: 'ইমেইল ঠিকানা নেই' });
    expect(written.body.data.photoNote.by.id).toBe(world.users.rpmDhaka);
    // the old version is refused once the comment changed the donor
    expect((await note(rpm, s.without, first, 'অন্য কারণ')).status).toBe(412);
    await noted(rpm, s.projectId, s.without, 'ফোন নম্বরও নেই');
    const listed = await api()
      .get(`/api/v1/projects/${s.projectId}/donors`)
      .query({ limit: 100 })
      .set(bearer(await as(world.users.pm)));
    expect(
      (listed.body.data as { id: string; photoNote: { text: string } | null }[]).find(
        (d) => d.id === s.without,
      )!.photoNote!.text,
    ).toBe('ফোন নম্বরও নেই');
    const { rows } = await h.db.query<{ old: unknown; new: unknown }>(
      `SELECT old, new FROM audit_log WHERE entity_id = $1 AND action = 'donor.photo_note_written'
        ORDER BY created_at, id`,
      [s.without],
    );
    expect(rows.map((r) => [r.old, r.new])).toEqual([
      [{ photoNote: null }, { photoNote: 'ইমেইল ঠিকানা নেই' }],
      [{ photoNote: 'ইমেইল ঠিকানা নেই' }, { photoNote: 'ফোন নম্বরও নেই' }],
    ]);
  });

  it('refuses an empty comment, an unknown or cancelled donor, an RPM of another region, a volunteer and a closed session', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const version = await versionOf(rpm, s.projectId, s.without);
    expect((await note(rpm, s.without, version, '   ')).status).toBe(422);
    // the Rangpur RPM once their area is no longer on the session
    await h.db.query(`DELETE FROM project_areas WHERE project_id = $1 AND rpm_user_id = $2`, [
      s.projectId,
      world.users.rpmRangpur,
    ]);
    expect((await note(await as(world.users.rpmRangpur), s.without, version, 'কারণ')).status).toBe(
      404,
    );
    expect((await note(await as(first), s.without, version, 'কারণ')).status).toBe(403);
    expect((await note(rpm, randomUUID(), version, 'কারণ')).status).toBe(404);
    const loose = (await donorsOf(s.projectId)).find(
      (id) => ![s.withBoth, s.withEmail, s.without].some((d) => d === id),
    )!;
    const cancelled = await api()
      .post(`/api/v1/donors/${loose}/cancel`)
      .set(bearer(rpm))
      .send({ reason: 'paid twice by mistake' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const onCancelled = await note(rpm, loose, cancelled.body.data.version, 'কারণ');
    expect(onCancelled.status).toBe(409);
    expect(onCancelled.body.error.code).toBe('qurbani.donor_cancelled');
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [s.projectId]);
    const closed = await note(rpm, s.without, version, 'কারণ');
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('project.read_only');
  });
});
