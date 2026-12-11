import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { UPLOAD_RULES } from '@css/shared/files';
import type * as Effective from '../../src/access/effective.js';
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

const grantReads = vi.hoisted(() => ({ users: [] as string[] }));
vi.mock('../../src/access/effective.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Effective>();
  return {
    ...actual,
    loadAccessFacts: (...args: Parameters<typeof actual.loadAccessFacts>) => {
      grantReads.users.push(args[1]);
      return actual.loadAccessFacts(...args);
    },
  };
});

// A distributed application completes only when the photos its project's rule asks are on the
// server, and only then does its cost reach the budget; who uploads and reads those photos.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

const DAY = '2026-11-20';
let fill = 0;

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
  await h.db.query('UPDATE projects SET cost_per_beneficiary = 900 WHERE id = $1', [world.a1.id]);
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, $5), ($3, $2, 'distribution', true, $4)`,
    [
      randomUUID(),
      world.a1.id,
      randomUUID(),
      JSON.stringify({ rule: 'individual' }),
      JSON.stringify({
        package_items: [
          { code: 'rice', label: { bn: 'চাল', en: 'Rice' } },
          { code: 'oil', label: { bn: 'তেল', en: 'Oil' } },
        ],
      }),
    ],
  );
  // the Dhaka volunteer received a hundred packages on the project
  const volunteerId = await volunteerOf(world.users.general);
  await h.db.query(
    `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address,
       dispatched_by, received_quantity, received_on, planned_on, received_by, received_at)
     VALUES ($1, $2, $3, 100, '2026-11-10', $4, $5, 100, '2026-11-11', '2026-11-20', $6, now())`,
    [
      randomUUID(),
      world.a1.id,
      volunteerId,
      JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' }),
      world.users.rpmDhaka,
      world.users.general,
    ],
  );
  await h.db.query(
    `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
     VALUES ($1, $2, $3, 'package', 'received', 100)`,
    [randomUUID(), world.a1.id, volunteerId],
  );
});
afterAll(async () => h.close());

async function volunteerOf(userId: string) {
  return (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId])
  ).rows[0]!.id;
}

const setRule = (rule: string) =>
  h.db.query(
    `UPDATE project_components SET settings = $2
      WHERE project_id = $1 AND component_key = 'distribution'`,
    [world.a1.id, JSON.stringify({ rule })],
  );

/** An approved application of the Dhaka volunteer, waiting for its package. */
async function waiting() {
  const beneficiaryId = (await f.beneficiary(h.db, world.dhaka)) as string;
  return (await f.application(
    h.db,
    { project: world.a1, loc: world.dhaka },
    {
      beneficiary_id: beneficiaryId,
      owner_volunteer_id: await volunteerOf(world.users.general),
      created_by_user_id: world.users.general,
      status: 'implementation',
      approved_at: new Date('2026-11-05T06:00:00Z'),
    },
  )) as string;
}

async function record(s: Session, applicationId: string, body: Record<string, unknown>) {
  const res = await api()
    .put(`/api/v1/applications/${applicationId}/distribution`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), on: DAY, photoCount: 0, ...body });
  expect(res.status).toBe(200);
  return res.body.data as { id: string; groupActivityId: string | null };
}

/** A small JPEG whose bytes no other upload of the run shares. */
const photo = () => {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill, head.length);
  return bytes;
};
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const minutesFromNow = (minutes: number) =>
  new Date(h.clock.now().getTime() + minutes * 60_000).toISOString();

function start(s: Session, activityId: string, bytes: Buffer, over: Record<string, unknown> = {}) {
  return api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'distribution_proof',
      entityType: 'activity',
      entityId: activityId,
      slot: 'distribution_proof',
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      capturedAt: minutesFromNow(-2),
      recordCreatedAt: minutesFromNow(-1),
      gps: { lat: 23.81, lng: 90.41, accuracyM: 8 },
      source: 'camera',
      ...over,
    });
}

/** Starts an upload of one photo to an activity and sends its part; answers the session's id. */
async function sent(
  s: Session,
  activityId: string,
  bytes = photo(),
  over: Record<string, unknown> = {},
) {
  const created = await start(s, activityId, bytes, over);
  expect(created.status).toBe(201);
  const id = created.body.data.id as string;
  expect(bytes.length).toBeLessThan(UPLOAD_RULES.partSize);
  const part = await api()
    .put(`/api/v1/upload-sessions/${id}/parts/1`)
    .set(bearer(s))
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(part.status).toBe(200);
  return id;
}
const finalize = (s: Session, id: string) =>
  api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));

/** Uploads one photo to an activity and answers the finalize's response. */
async function upload(
  s: Session,
  activityId: string,
  bytes = photo(),
  over: Record<string, unknown> = {},
) {
  return finalize(s, await sent(s, activityId, bytes, over));
}

async function statusOf(applicationId: string) {
  return (
    await h.db.query<{ status: string; completed_by: string | null }>(
      'SELECT status, completed_by FROM applications WHERE id = $1',
      [applicationId],
    )
  ).rows[0]!;
}
async function ledgerOf(applicationId: string, bucket = 'spent') {
  return (
    await h.db.query<{
      bucket: string;
      amount: string;
      reference_type: string;
      reference_id: string;
    }>(
      `SELECT bucket, amount, reference_type, reference_id FROM budget_ledger
        WHERE application_id = $1 AND bucket = $2 ORDER BY id`,
      [applicationId, bucket],
    )
  ).rows;
}
async function completionAudits(applicationId: string) {
  return (
    await h.db.query(
      `SELECT id FROM audit_log WHERE entity_type = 'application' AND entity_id = $1
          AND action = 'application.completed'`,
      [applicationId],
    )
  ).rows;
}

describe('door to door', () => {
  it('waits for the photo, then completes once with its cost in the budget', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, { outcome: 'distributed', photoCount: 1 });
    expect(row.groupActivityId).toBeNull();
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
    expect(await ledgerOf(app)).toEqual([]);

    expect((await upload(volunteer, row.id)).status).toBe(201);
    expect(await statusOf(app)).toEqual({ status: 'completed', completed_by: world.users.general });
    expect(await completionAudits(app)).toHaveLength(1);
    expect(await ledgerOf(app)).toEqual([
      { bucket: 'spent', amount: '900.00', reference_type: 'activity', reference_id: row.id },
    ]);
    // the approval it holds carries the same cost, once
    expect(await ledgerOf(app, 'approved')).toEqual([
      { bucket: 'approved', amount: '900.00', reference_type: 'application', reference_id: app },
    ]);
  });

  it("reads the volunteer's grants once for the photo that completes the row", async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, { outcome: 'distributed', photoCount: 1 });
    const id = await sent(volunteer, row.id);
    grantReads.users = [];
    expect((await finalize(volunteer, id)).status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
    expect(grantReads.users.filter((u) => u === world.users.general)).toHaveLength(1);
  });

  it('posts no cost for a project without a cost per beneficiary, or with a cost of 0', async () => {
    await setRule('individual');
    try {
      for (const cost of [null, 0]) {
        await h.db.query('UPDATE projects SET cost_per_beneficiary = $2 WHERE id = $1', [
          world.a1.id,
          cost,
        ]);
        const volunteer = await as(world.users.general);
        const app = await waiting();
        const row = await record(volunteer, app, { outcome: 'distributed', photoCount: 1 });
        expect((await upload(volunteer, row.id)).status).toBe(201);
        expect(await statusOf(app)).toMatchObject({ status: 'completed' });
        expect(await ledgerOf(app)).toEqual([]);
        expect(await ledgerOf(app, 'approved')).toEqual([]);
      }
    } finally {
      await h.db.query('UPDATE projects SET cost_per_beneficiary = 900 WHERE id = $1', [
        world.a1.id,
      ]);
    }
  });

  it('keeps a partly given package open, then completes it with the photo of its first part', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const part = await record(volunteer, app, {
      outcome: 'partial',
      photoCount: 1,
      items: [
        { code: 'rice', received: true },
        { code: 'oil', received: false },
      ],
    });
    expect((await upload(volunteer, part.id)).status).toBe(201);
    // the rest of the package is still to come
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
    expect(await ledgerOf(app)).toEqual([]);
    await record(volunteer, app, { outcome: 'distributed', on: '2026-11-22' });
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
    expect(await ledgerOf(app)).toEqual([
      { bucket: 'spent', amount: '900.00', reference_type: 'activity', reference_id: part.id },
    ]);
  });

  it('waits for every photo the row announced', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, { outcome: 'distributed', photoCount: 2 });
    expect((await upload(volunteer, row.id)).status).toBe(201);
    // the second photo is still on the phone
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
    expect((await upload(volunteer, row.id)).status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
    expect(await ledgerOf(app)).toHaveLength(1);
  });

  it('refuses the same photo file twice in the project', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const bytes = photo();
    const first = await record(volunteer, await waiting(), {
      outcome: 'distributed',
      photoCount: 1,
    });
    expect((await upload(volunteer, first.id, bytes)).status).toBe(201);
    const second = await record(volunteer, await waiting(), {
      outcome: 'distributed',
      photoCount: 1,
    });
    const again = await upload(volunteer, second.id, bytes);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('file.duplicate');
  });

  it('takes a new photo for a row whose first was refused as a copy, and only from its volunteer', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const bytes = photo();
    const first = await record(volunteer, await waiting(), {
      outcome: 'distributed',
      photoCount: 1,
    });
    expect((await upload(volunteer, first.id, bytes)).status).toBe(201);
    const app = await waiting();
    const row = await record(volunteer, app, { outcome: 'distributed', photoCount: 1 });
    expect((await upload(volunteer, row.id, bytes)).status).toBe(409);
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
    // another volunteer of the project cannot send the row's photo in its place
    const other = await as(world.users.rangpurVolunteer);
    expect((await start(other, row.id, photo())).status).toBe(404);
    // the phone takes the photo again, and the row completes with it
    expect((await upload(volunteer, row.id, photo())).status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
  });

  it('flags a gallery photo under camera only, and a capture long before the row', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const row = await record(volunteer, await waiting(), { outcome: 'distributed', photoCount: 2 });
    const gallery = await upload(volunteer, row.id, photo(), { source: 'gallery' });
    expect(gallery.status).toBe(201);
    expect(gallery.body.data.flags).toContain('gallery_under_camera_only');
    const old = await upload(volunteer, row.id, photo(), {
      capturedAt: minutesFromNow(-3 * 24 * 60),
    });
    expect(old.status).toBe(201);
    expect(old.body.data.flags).toContain('stale_capture');
  });
});

describe('a gathered distribution', () => {
  it("completes the day's rows once the day's group photo is in, and later rows at once", async () => {
    await setRule('group');
    const volunteer = await as(world.users.general);
    const apps = [await waiting(), await waiting()];
    const rows = [];
    for (const app of apps) rows.push(await record(volunteer, app, { outcome: 'distributed' }));
    const group = rows[0]!.groupActivityId!;
    expect(group).toBeTruthy();
    expect(rows[1]!.groupActivityId).toBe(group);
    for (const app of apps) expect(await statusOf(app)).toMatchObject({ status: 'implementation' });

    expect((await upload(volunteer, group)).status).toBe(201);
    for (const app of apps) {
      expect(await statusOf(app)).toMatchObject({ status: 'completed' });
      expect(await ledgerOf(app)).toHaveLength(1);
    }
    // a row of the same day after the group photo needs nothing more
    const late = await waiting();
    expect((await record(volunteer, late, { outcome: 'distributed' })).groupActivityId).toBe(group);
    expect(await statusOf(late)).toMatchObject({ status: 'completed' });
  });

  it("keeps the group photo to its volunteer and the officials of the volunteer's area", async () => {
    await setRule('group');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, { outcome: 'distributed', on: '2026-11-19' });
    const group = row.groupActivityId!;
    // another volunteer cannot upload to the group activity
    const other = await as(world.users.rangpurVolunteer);
    expect((await start(other, group, photo())).status).toBe(404);

    const done = await upload(volunteer, group);
    expect(done.status).toBe(201);
    const fileId = done.body.data.id as string;
    const read = (s: Session) => api().get(`/api/v1/files/${fileId}`).set(bearer(s));
    expect((await read(other)).status).toBe(404);
    expect((await read(await as(world.users.rpmRangpur))).status).toBe(404);
    expect((await read(await as(world.users.rpmDhaka))).status).toBe(200);
    expect((await read(volunteer)).status).toBe(200);
  });
});

describe('both photos', () => {
  it("needs the beneficiary's photo and the day's group photo", async () => {
    await setRule('both');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, {
      outcome: 'distributed',
      photoCount: 1,
      on: '2026-11-18',
    });
    expect((await upload(volunteer, row.id)).status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
    expect((await upload(volunteer, row.groupActivityId!)).status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
  });
});

describe("a row's photos", () => {
  it('attach to a damaged row after it arrives, and its alert then says so', async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const row = await record(volunteer, app, {
      outcome: 'damaged',
      reason: 'বৃষ্টিতে ভিজে গেছে',
      photoCount: 1,
    });
    expect((await upload(volunteer, row.id)).status).toBe(201);
    const alert = await h.db.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM alerts WHERE kind = 'damaged_goods' AND subject_id = $1`,
      [row.id],
    );
    expect(alert.rows[0]!.details).toMatchObject({ applicationId: app, photosIn: true });
    // damaged goods complete nothing
    expect(await statusOf(app)).toMatchObject({ status: 'implementation' });
  });

  it('of damaged goods the office writes come from the office, once, inside its area', async () => {
    await setRule('individual');
    const rpm = await as(world.users.rpmDhaka);
    const app = await waiting();
    const damaged = { outcome: 'damaged', reason: 'গুদামে ইঁদুরে কেটেছে' };
    // the office names the damage photo it sends, as the volunteer does
    const refused = await api()
      .put(`/api/v1/applications/${app}/distribution`)
      .set(bearer(rpm))
      .send({ clientUuid: randomUUID(), on: DAY, photoCount: 0, ...damaged });
    expect(refused.status).toBe(422);
    const row = await record(rpm, app, { ...damaged, photoCount: 1 });
    const alertOf = async () =>
      (
        await h.db.query<{ details: Record<string, unknown> }>(
          `SELECT details FROM alerts WHERE kind = 'damaged_goods' AND subject_id = $1`,
          [row.id],
        )
      ).rows[0]!.details;
    expect(await alertOf()).toMatchObject({ applicationId: app, photosIn: false });
    // the official is named with the volunteer the row belongs to
    const audit = await h.db.query<{ actor_user_id: string; on_behalf_of_user_id: string }>(
      `SELECT actor_user_id, on_behalf_of_user_id FROM audit_log
        WHERE entity_id = $1 AND action = 'outcome.damaged'`,
      [app],
    );
    expect(audit.rows).toEqual([
      { actor_user_id: world.users.rpmDhaka, on_behalf_of_user_id: world.users.general },
    ]);
    // an official of another region reaches neither the row nor its photo
    const rangpur = await as(world.users.rpmRangpur);
    const outside = await api()
      .put(`/api/v1/applications/${app}/distribution`)
      .set(bearer(rangpur))
      .send({ clientUuid: randomUUID(), on: DAY, ...damaged, photoCount: 1 });
    expect(outside.status).toBe(404);
    expect((await start(rangpur, row.id, photo())).status).toBe(404);
    // a file that is not a photo is refused from the office as from anyone
    expect((await start(rpm, row.id, photo(), { mime: 'application/pdf' })).status).toBe(415);
    // a photo from the office's computer is taken, and marked under a camera-only rule
    const sentPhoto = await upload(rpm, row.id, photo(), { source: 'gallery' });
    expect(sentPhoto.status).toBe(201);
    expect(sentPhoto.body.data.flags).toContain('gallery_under_camera_only');
    expect(await alertOf()).toMatchObject({ photosIn: true });
    // an application counts its damaged goods once
    const again = await api()
      .put(`/api/v1/applications/${app}/distribution`)
      .set(bearer(rpm))
      .send({ clientUuid: randomUUID(), on: DAY, ...damaged, photoCount: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('distribution.damaged_once');
  });

  it('of a damaged row may be added later by an official of the area, from its alert', async () => {
    await setRule('individual');
    const rpm = await as(world.users.rpmDhaka);
    const row = await record(rpm, await waiting(), {
      outcome: 'damaged',
      reason: 'বন্যার পানিতে ভেসে গেছে',
      photoCount: 1,
    });
    // the alert tells its readers the photo has not come, and who of them may add it
    const photosOf = async (userId: string) => {
      const res = await api()
        .get(`/api/v1/projects/${world.a1.id}/alerts?kind=damaged_goods&limit=100`)
        .set(bearer(await as(userId)));
      expect(res.status).toBe(200);
      return (res.body.data as { photos: unknown; subject?: unknown; id: string }[])
        .map((r) => r.photos)
        .find((p) => (p as { activityId?: string } | null)?.activityId === row.id);
    };
    expect(await photosOf(world.users.rpmDhaka)).toEqual({
      activityId: row.id,
      in: false,
      mayAdd: true,
    });
    expect(await photosOf(world.users.rpmRangpur)).toBeUndefined();
    // a reader of the alerts whose upload was taken away on the session reads it, adds nothing
    const revoked = randomUUID();
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, 'file.upload', 'revoke', 'PROJECT', $3, 'Test override', $4)`,
      [revoked, world.users.pm, world.a1.id, world.users.admin],
    );
    expect(await photosOf(world.users.pm)).toEqual({
      activityId: row.id,
      in: false,
      mayAdd: false,
    });
    await h.db.query('DELETE FROM user_permissions WHERE id = $1', [revoked]);
    // the area's Project Executive adds the photo the RPM did not send
    const executive = await as(world.users.executive);
    expect((await upload(executive, row.id)).status).toBe(201);
    const alert = await h.db.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM alerts WHERE kind = 'damaged_goods' AND subject_id = $1`,
      [row.id],
    );
    expect(alert.rows[0]!.details).toMatchObject({ photosIn: true });
    expect(await photosOf(world.users.rpmDhaka)).toEqual({
      activityId: row.id,
      in: true,
      mayAdd: false,
    });
    // a closed session takes no new photo, so its alert offers none to add
    const other = await record(rpm, await waiting(), {
      outcome: 'damaged',
      reason: 'বন্যার পানিতে ভেসে গেছে',
      photoCount: 1,
    });
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [world.a1.id]);
    try {
      const res = await api()
        .get(`/api/v1/projects/${world.a1.id}/alerts?kind=damaged_goods&limit=100`)
        .set(bearer(rpm));
      const photos = (res.body.data as { photos: { activityId: string } | null }[])
        .map((r) => r.photos)
        .find((p) => p?.activityId === other.id);
      expect(photos).toEqual({ activityId: other.id, in: false, mayAdd: false });
    } finally {
      await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [world.a1.id]);
    }
  });

  it("are read by the application's volunteer and the area's officials, and no one else", async () => {
    await setRule('individual');
    const volunteer = await as(world.users.general);
    const app = await waiting();
    // the RPM writes the row for the volunteer, who still sends its photo
    const rpm = await as(world.users.rpmDhaka);
    const row = await record(rpm, app, { outcome: 'distributed', photoCount: 1 });
    const done = await upload(volunteer, row.id);
    expect(done.status).toBe(201);
    expect(await statusOf(app)).toMatchObject({ status: 'completed' });
    const fileId = done.body.data.id as string;
    const read = (s: Session) => api().get(`/api/v1/files/${fileId}`).set(bearer(s));
    expect((await read(await as(world.users.rangpurVolunteer))).status).toBe(404);
    expect((await read(await as(world.users.rpmRangpur))).status).toBe(404);
    expect((await read(rpm)).status).toBe(200);
    expect((await read(volunteer)).status).toBe(200);
  });
});
