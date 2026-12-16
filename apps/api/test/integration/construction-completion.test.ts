import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// A finished house is completed by an official of its area: every stage done with its photo and
// no issue open. Its fixed cost is spent once and its photos lock; a house never finished is
// closed with the project at no cost.
let w: IssueWorld;
let users: IssueWorld['world']['users'];
const STAGES = ['materials_arrived', 'earth_filling', 'foundation', 'wall', 'roof', 'final_photo'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
  await setCost(250_000);
});
afterAll(async () => w.h.close());

const setCost = (cost: number | null) =>
  w.h.db.query('UPDATE projects SET cost_per_beneficiary = $2 WHERE id = $1', [w.project, cost]);
const path = (house: string, rest = '') => `/api/v1/applications/${house}/construction${rest}`;
const read = async (s: Session, house: string) =>
  (await w.api().get(path(house)).set(bearer(s))).body.data;
const started = async (owner?: string) => {
  const { id } = await w.house({ owner });
  const paid = await w.worker('paid');
  await w.hold(paid.userId, id, 'paid_volunteer');
  const daee = await w.worker('local_daee');
  await w.hold(daee.userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  return { id, paid };
};
const done = async (s: Session, house: string, stage: string, photoCount = 1) => {
  const res = await w
    .api()
    .put(path(house))
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      stage,
      outcome: 'stage_done',
      on: dhakaDate(w.h.clock.now()),
      photoCount,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.updates[0].id as string;
};
const photo = async (s: Session, update: string) => {
  const res = await w.uploadPhoto(s, update, 'construction_proof', {
    kind: 'construction_proof',
    entityType: 'activity',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};
/** A house with every stage done and photographed, written by the RPM; the ids of its updates. */
const finished = async (owner?: string) => {
  const { id, paid } = await started(owner);
  const s = await w.as(users.rpmDhaka);
  const updates: string[] = [];
  for (const stage of STAGES) {
    const update = await done(s, id, stage);
    await photo(s, update);
    updates.push(update);
  }
  return { id, paid, updates };
};
const complete = async (s: Session, house: string, ifMatch?: string) =>
  w
    .api()
    .post(path(house, '/complete'))
    .set(bearer(s))
    .set('If-Match', ifMatch ?? (await read(await w.as(users.monitoring), house)).etag);
const ledger = async (house: string, bucket = 'spent') =>
  (
    await w.h.db.query<{ amount: string; reference_type: string; reference_id: string }>(
      `SELECT amount, reference_type, reference_id FROM budget_ledger
        WHERE application_id = $1 AND bucket = $2 ORDER BY created_at, id`,
      [house, bucket],
    )
  ).rows;
const row = async (house: string) =>
  (
    await w.h.db.query<{ status: string; outcome: string | null }>(
      'SELECT status, outcome FROM applications WHERE id = $1',
      [house],
    )
  ).rows[0];

describe('completing a house', () => {
  it('spends its fixed cost once, locks its photos and tells its volunteer', async () => {
    const general = await w.worker('general');
    const { id, updates } = await finished(general.volunteerId);
    const s = await w.as(users.rpmDhaka);
    const before = await read(s, id);
    expect(before).toMatchObject({
      currentStage: null,
      mayComplete: true,
      missing: { stages: 0, photosOf: [], photosWaiting: 0, openIssues: 0 },
      completed: null,
    });

    // the official who recorded the last stage may complete it too
    const res = await complete(s, id, before.etag);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'completed',
      mayRecord: false,
      mayStepBack: false,
      mayComplete: false,
      completed: { by: { userId: users.rpmDhaka } },
    });
    expect(await row(id)).toEqual({ status: 'completed', outcome: 'built' });
    expect(await ledger(id)).toEqual([
      { amount: '250000.00', reference_type: 'activity', reference_id: updates.at(-1) },
    ]);

    const files = await w.h.db.query<{ locked_at: Date | null }>(
      `SELECT f.locked_at FROM files f JOIN file_links l ON l.file_id = f.id
        WHERE l.entity_id = ANY($1::uuid[])`,
      [updates],
    );
    expect(files.rows).toHaveLength(STAGES.length);
    expect(files.rows.every((f) => f.locked_at !== null)).toBe(true);
    const told = await w.h.db.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template_key = 'application_completed'`,
      [general.userId],
    );
    expect(told.rowCount).toBe(1);
    const audit = await w.h.db.query(
      `SELECT actor_user_id FROM audit_log WHERE entity_id = $1 AND action = 'application.completed'`,
      [id],
    );
    expect(audit.rows).toEqual([{ actor_user_id: users.rpmDhaka }]);

    expect((await complete(s, id)).status).toBe(409);
    expect((await complete(s, id, before.etag)).status).toBe(409);
    expect(await ledger(id)).toHaveLength(1);
  });

  it('is pressed once by two officials at the same moment', async () => {
    const { id } = await finished();
    const [rpm, executive] = [await w.as(users.rpmDhaka), await w.as(users.executive)];
    const { etag } = await read(rpm, id);
    const both = await Promise.all([complete(rpm, id, etag), complete(executive, id, etag)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await ledger(id)).toHaveLength(1);
  });

  it('names what is missing: a stage, a photo, a photo on the phone', async () => {
    const { id, paid } = await started();
    const s = await w.as(users.executive);
    const writer = await w.as(paid.userId);
    for (const stage of STAGES.slice(0, -1)) await photo(writer, await done(writer, id, stage));
    const open = await complete(s, id);
    expect([open.status, open.body.error.code]).toEqual([
      409,
      'workflow.guard.stages_all_completed',
    ]);

    const last = await done(writer, id, 'final_photo', 2);
    expect((await read(s, id)).missing).toEqual({
      stages: 0,
      photosOf: ['final_photo'],
      photosWaiting: 2,
      openIssues: 0,
    });
    const bare = await complete(s, id);
    expect(bare.body.error).toMatchObject({
      code: 'workflow.guard.evidence_photo_present',
      details: [{ path: 'final_photo', code: 'house.photo_missing' }],
    });

    await photo(writer, last);
    const waiting = await complete(s, id);
    expect(waiting.body.error).toMatchObject({
      code: 'workflow.guard.photos_not_pending_sync',
      details: [{ path: 'photos', code: 'house.photos_waiting' }],
    });
    expect(await ledger(id)).toEqual([]);
    await photo(writer, last);
    expect((await complete(s, id)).status).toBe(200);
  });

  it('waits for the issues of the house alone', async () => {
    const { id } = await finished();
    const other = await started();
    await w.raised(users.rpmDhaka);
    await w.raised(users.rpmDhaka, { applicationId: other.id });
    const own = await w.raised(users.rpmDhaka, { applicationId: id });
    const s = await w.as(users.rpmDhaka);
    const refused = await complete(s, id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: 'workflow.guard.issues_all_resolved',
      details: [{ path: 'issues', code: 'house.issues_open' }],
    });
    expect(refused.body.error.details[0].message).toBe('এই ঘরের 1টি সমস্যা এখনও মেটেনি।');
    expect((await read(s, id)).missing.openIssues).toBe(1);
    expect((await w.step(s, own, 'resolve', { resolution: 'মিটেছে' })).status).toBe(200);
    expect((await complete(s, id)).status).toBe(200);
  });

  it('is an official’s of the area, on the version they read', async () => {
    const { id, paid } = await finished();
    const writer = await w.as(paid.userId);
    expect((await complete(writer, id)).status).toBe(403);
    expect((await read(writer, id)).mayComplete).toBe(false);
    expect((await complete(await w.as(users.rpmRangpur), id)).status).toBe(404);
    const stale = await complete(await w.as(users.rpmDhaka), id, '"2020-01-01T00:00:00.000Z"');
    expect(stale.status).toBe(412);
    expect((await row(id))?.status).toBe('implementation');
  });

  it('spends nothing where the project has no cost of a house', async () => {
    await setCost(null);
    try {
      const { id } = await finished();
      expect((await complete(await w.as(users.rpmDhaka), id)).status).toBe(200);
      expect(await ledger(id)).toEqual([]);
    } finally {
      await setCost(250_000);
    }
  });

  it('keeps a voucher file out of the account', async () => {
    const { id } = await finished();
    const s = await w.as(users.rpmDhaka);
    const all = () =>
      w.h.db.query('SELECT count(*)::int AS n FROM budget_ledger WHERE project_id = $1', [
        w.project,
      ]);
    const before = (await all()).rows[0];
    const sent = await w.uploadPhoto(s, id, 'voucher', {
      kind: 'voucher',
      entityType: 'application',
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect((await all()).rows[0]).toEqual(before);
  });
});

describe('the close of the project', () => {
  it('closes a house never finished as not built, at no cost, and keeps a built one', async () => {
    const built = await finished();
    const s = await w.as(users.rpmDhaka);
    expect((await complete(s, built.id)).status).toBe(200);
    const { id } = await started();
    const pm = await w.as(users.pm);
    const at = async (step: string) => {
      const project = await w.api().get(`/api/v1/projects/${w.project}`).set(bearer(pm));
      const res = await w
        .api()
        .post(`/api/v1/projects/${w.project}/${step}`)
        .set(bearer(pm))
        .set('If-Match', project.headers.etag as string)
        .send({ reason: 'কাজ শেষ' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await at('start-closing');
    await at('close');
    expect(await row(id)).toEqual({ status: 'closed', outcome: 'not_built' });
    expect(await ledger(id)).toEqual([]);
    expect(await row(built.id)).toEqual({ status: 'closed', outcome: 'built' });
    expect(await ledger(built.id)).toHaveLength(1);
    const sum = (rows: { amount: string }[]) => rows.reduce((n, r) => n + Number(r.amount), 0);
    expect(sum(await ledger(id, 'approved'))).toBe(0);
    expect(sum(await ledger(built.id, 'approved'))).toBe(250_000);
  });
});
