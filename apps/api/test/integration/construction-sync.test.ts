import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The houses of a paid volunteer on the phone: what the data set carries of them, and the day's
// updates written without network and sent in a batch.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
afterAll(async () => w.h.close());

const today = () => dhakaDate(w.h.clock.now());
/** A house at work with both its people, for the paid volunteer named or a new one. */
const houseAtWork = async (paidUserId?: string) => {
  const { id, nid, appNo } = await w.house();
  const paid = paidUserId ?? (await w.worker('paid')).userId;
  await w.hold(paid, id, 'paid_volunteer');
  await w.hold((await w.worker('local_daee')).userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  return { id, nid, appNo, paid };
};
const snapshot = async (s: Session) => {
  const res = await w.api().get('/api/v1/sync/snapshot').set(bearer(s));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};
const housesOf = async (s: Session) =>
  ((await snapshot(s)).construction as { houses: { applicationId: string }[] }[]).flatMap(
    (c) => c.houses,
  ) as Record<string, unknown>[];
const record = (target: string, payload: object = {}, clientUuid = randomUUID()) => {
  const now = w.h.clock.now().toISOString();
  return {
    clientUuid,
    kind: 'construction_update',
    target,
    projectId: w.project,
    payload: {
      stage: 'materials_arrived',
      outcome: 'in_progress',
      on: today(),
      photoCount: 0,
      ...payload,
    },
    clientCreatedAt: now,
    clientUpdatedAt: now,
  };
};
const send = async (s: Session, records: object[]) => {
  const res = await w
    .api()
    .post('/api/v1/sync/batch')
    .set(bearer(s))
    .set('Idempotency-Key', randomUUID())
    .send({ deviceTime: w.h.clock.now().toISOString(), records });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.results as { result: string; code?: string; serverId?: string }[];
};
const written = async (id: string) =>
  (
    await w.h.db.query<{ id: string; stage: string; outcome: string }>(
      `SELECT id, stage, outcome FROM activities
        WHERE application_id = $1 AND type = 'construction' ORDER BY id`,
      [id],
    )
  ).rows;

describe('the houses in the data set', () => {
  it("holds only the person's own, with the name, the village and the number alone", async () => {
    const mine = await houseAtWork();
    const others = await houseAtWork();
    const s = await w.as(mine.paid);
    const data = await snapshot(s);
    expect(data.construction).toHaveLength(1);
    const [set] = data.construction;
    expect(set).toMatchObject({ projectId: w.project, photoSource: 'camera_only' });
    expect(set.stages.length).toBeGreaterThan(1);
    expect(set.issueTypes.map((t: { code: string }) => t.code)).toContain('material_shortage');
    expect(set.houses).toHaveLength(1);
    expect(set.houses[0]).toEqual({
      applicationId: mine.id,
      appNo: mine.appNo,
      beneficiaryName: expect.any(String),
      village: expect.toSatisfy((v: unknown) => v === null || typeof v === 'string'),
      receiverName: null,
      status: 'implementation',
      stages: expect.arrayContaining([{ key: 'materials_arrived', status: 'pending' }]),
      currentStage: 'materials_arrived',
      mayRecord: true,
      stuckIssueOpen: false,
      lastUpdate: null,
    });
    const text = JSON.stringify(data.construction);
    expect(text).not.toContain(mine.nid);
    expect(text).not.toContain(others.id);
  });

  it('carries no house for a volunteer of another kind, nor for an official', async () => {
    const general = await w.worker('general');
    const { id } = await w.house({ owner: general.volunteerId });
    await w.hold((await w.worker('paid')).userId, id, 'paid_volunteer');
    expect((await snapshot(await w.as(general.userId))).construction).toEqual([]);
    expect((await snapshot(await w.as(users.rpmDhaka))).construction).toEqual([]);
  });

  it('waits for both people, and says where the house stands and who wrote last', async () => {
    const paid = (await w.worker('paid')).userId;
    const { id } = await w.house();
    await w.hold(paid, id, 'paid_volunteer');
    const s = await w.as(paid);
    expect(await housesOf(s)).toMatchObject([{ applicationId: id, mayRecord: false }]);
    await w.hold((await w.worker('local_daee')).userId, id, 'local_daee');
    const issue = { typeCode: 'material_shortage', description: 'রড আসেনি' };
    const [sent] = await send(s, [record(id, { outcome: 'blocked', issue })]);
    expect(await housesOf(s)).toMatchObject([
      {
        mayRecord: true,
        stuckIssueOpen: true,
        currentStage: 'materials_arrived',
        stages: expect.arrayContaining([{ key: 'materials_arrived', status: 'blocked' }]),
        lastUpdate: { id: sent!.serverId, outcome: 'blocked', on: today(), own: true },
      },
    ]);
  });
});

describe('updates sent from the phone', () => {
  it('writes a finished stage and then the next one, once each', async () => {
    const { id, paid } = await houseAtWork();
    const s = await w.as(paid);
    const set = (await snapshot(s)).construction[0] as { stages: { key: string }[] };
    const next = set.stages[1]!.key;
    const records = [
      record(id, { outcome: 'stage_done', photoCount: 1 }),
      record(id, { stage: next, comment: 'কাজ শুরু' }),
    ];
    const results = await send(s, records);
    expect(results).toMatchObject([{ result: 'synced' }, { result: 'synced' }]);
    const rows = await written(id);
    expect(rows).toMatchObject([
      { stage: 'materials_arrived', outcome: 'stage_done' },
      { stage: next, outcome: 'in_progress' },
    ]);
    // the server id is the update's activity, where its photo goes
    expect(results.map((r) => r.serverId)).toEqual(rows.map((r) => r.id));
    const photo = await w.uploadPhoto(s, results[0]!.serverId!, 'construction_proof', {
      kind: 'construction_proof',
      entityType: 'activity',
    });
    expect(photo.status, JSON.stringify(photo.body)).toBe(201);
    // a phone that never heard the answer sends them again
    expect((await send(s, records)).map((r) => r.serverId)).toEqual(rows.map((r) => r.id));
    expect(await written(id)).toHaveLength(2);
  });

  it('is refused in words when the office moved the house meanwhile', async () => {
    const { id, paid } = await houseAtWork();
    const s = await w.as(paid);
    const stages = (await snapshot(s)).construction[0].stages as { key: string }[];
    await send(s, [record(id, { outcome: 'stage_done', photoCount: 1 })]);
    const office = await w.as(users.rpmDhaka);
    const house = await w.api().get(`/api/v1/applications/${id}/construction`).set(bearer(office));
    const back = await w
      .api()
      .post(`/api/v1/applications/${id}/construction/step-back`)
      .set(bearer(office))
      .set('If-Match', house.body.data.etag)
      .send({ stage: 'materials_arrived', reason: 'মালামাল কম' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const [late] = await send(s, [record(id, { stage: stages[1]!.key })]);
    expect(late).toMatchObject({ result: 'failed', code: 'house.stage_not_current' });
    expect(await written(id)).toHaveLength(1);
  });

  it('asks the problem again when the office solved the earlier one meanwhile', async () => {
    const { id, paid } = await houseAtWork();
    const s = await w.as(paid);
    const [late] = await send(s, [record(id, { outcome: 'blocked' })]);
    expect(late).toMatchObject({ result: 'failed', code: 'house.issue_needed' });
  });

  it('is refused once the house went to somebody else, and leaves the phone', async () => {
    const { id, paid } = await houseAtWork();
    const other = (await w.worker('paid')).userId;
    await w.h.db.query(
      `UPDATE work_assignments SET active_to = now() WHERE target_id = $1 AND kind = 'paid_volunteer'`,
      [id],
    );
    await w.hold(other, id, 'paid_volunteer');
    const s = await w.as(paid);
    const [late] = await send(s, [record(id)]);
    expect(late).toMatchObject({ result: 'failed', code: 'sync.not_permitted' });
    expect(await housesOf(s)).toEqual([]);
    expect(await written(id)).toEqual([]);
    expect(await housesOf(await w.as(other))).toMatchObject([{ applicationId: id }]);
  });

  it("is refused once the person's work on the project ended", async () => {
    const paid = await w.worker('paid');
    const { id } = await houseAtWork(paid.userId);
    await w.endWork(paid.volunteerId);
    const s = await w.as(paid.userId);
    // with no work left, neither the batch nor the data set is theirs to call
    const sent = await w
      .api()
      .post('/api/v1/sync/batch')
      .set(bearer(s))
      .set('Idempotency-Key', randomUUID())
      .send({ deviceTime: w.h.clock.now().toISOString(), records: [record(id)] });
    const pulled = await w.api().get('/api/v1/sync/snapshot').set(bearer(s));
    for (const res of [sent, pulled]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('permission.denied');
    }
    expect(await written(id)).toEqual([]);
  });

  it("refuses an id another person's update holds, and a record that names no house", async () => {
    const mine = await houseAtWork();
    const theirs = await houseAtWork();
    const first = record(theirs.id);
    await send(await w.as(theirs.paid), [first]);
    const s = await w.as(mine.paid);
    const results = await send(s, [
      record(mine.id, {}, first.clientUuid),
      { ...record(mine.id), target: undefined },
    ]);
    expect(results).toMatchObject([
      { result: 'failed', code: 'sync.not_permitted' },
      { result: 'failed', code: 'sync.target_unknown' },
    ]);
    expect(await written(mine.id)).toEqual([]);
  });
});
