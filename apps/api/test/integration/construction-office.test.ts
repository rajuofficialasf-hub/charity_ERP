import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// What the office follows on its houses: the stuck ones and the day of the last update on the
// list, the vouchers officials attach to a house, and a closed house that stays readable.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
afterAll(async () => w.h.close());

const today = (daysAgo = 0) =>
  dhakaDate(new Date(w.h.clock.now().getTime() - daysAgo * 86_400_000));
const houseAtWork = async (owner?: string) => {
  const { id } = await w.house({ owner });
  const paid = await w.worker('paid');
  await w.hold(paid.userId, id, 'paid_volunteer');
  const daee = await w.worker('local_daee');
  await w.hold(daee.userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  return { id, paid: paid.userId, daee: daee.userId };
};
const progress = async (s: Session, id: string) =>
  w.api().get(`/api/v1/applications/${id}/construction`).set(bearer(s));
const write = async (s: Session, id: string, body: object) => {
  const res = await w
    .api()
    .put(`/api/v1/applications/${id}/construction`)
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      stage: 'materials_arrived',
      outcome: 'in_progress',
      on: today(),
      photoCount: 0,
      ...body,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};
const listed = async (s: Session, id: string) =>
  (
    await w.api().get(`/api/v1/projects/${w.project}/houses?limit=50`).set(bearer(s))
  ).body.data.find((h: { id: string }) => h.id === id);
const problem = { issue: { typeCode: 'material_shortage', description: 'রড আসেনি' } };

describe('the list of houses', () => {
  it('marks a stuck house and carries the day of its last update', async () => {
    const { id } = await houseAtWork();
    const s = await w.as(users.rpmDhaka);
    // a house carries no money paid ahead, even for a reader of the ledger
    expect(await listed(s, id)).toMatchObject({ stuck: false, updatedOn: null, money: null });
    await write(s, id, { on: today(3) });
    expect(await listed(s, id)).toMatchObject({ stuck: false, updatedOn: today(3) });
    const stuck = await write(s, id, { outcome: 'blocked', on: today(1), ...problem });
    expect(stuck.stuckIssueOpen).toBe(true);
    expect(await listed(s, id)).toMatchObject({ stuck: true, updatedOn: today(1) });
    // an earlier day written afterwards does not make the house look older
    await write(s, id, { on: today(2) });
    expect(await listed(s, id)).toMatchObject({ stuck: false, updatedOn: today(1) });
  });

  it('reads an update taken back as if it was not written', async () => {
    const { id } = await houseAtWork();
    const s = await w.as(users.rpmDhaka);
    const view = await write(s, id, { outcome: 'blocked', ...problem });
    await w
      .api()
      .post(`/api/v1/applications/${id}/construction/updates/${view.updates[0].id}/withdraw`)
      .set(bearer(s));
    expect(await listed(s, id)).toMatchObject({ stuck: false, updatedOn: null });
  });
});

describe('the vouchers of a house', () => {
  const add = (s: Session, id: string) =>
    w.uploadPhoto(s, id, 'voucher', { kind: 'voucher', entityType: 'application' });

  it('are added and read by officials alone', async () => {
    const general = await w.worker('general');
    const { id, paid, daee } = await houseAtWork(general.volunteerId);
    const rpm = await w.as(users.rpmDhaka);
    expect((await progress(rpm, id)).body.data).toMatchObject({
      vouchers: [],
      mayAddVoucher: true,
    });
    const sent = await add(rpm, id);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const fileId = sent.body.data.id as string;
    expect((await progress(rpm, id)).body.data.vouchers).toMatchObject([
      { fileId, mime: 'image/jpeg' },
    ]);
    await w.h.db.query(`UPDATE files SET virus_scan = 'clean' WHERE id = $1`, [fileId]);
    const file = (s: Session) => w.api().get(`/api/v1/files/${fileId}/content`).set(bearer(s));
    expect((await file(await w.as(users.executive))).status).toBe(200);
    // the owner reaches the application and is refused by the kind; the two workers do not reach it
    for (const [userId, refusal] of [
      [general.userId, 403],
      [paid, 404],
      [daee, 404],
    ] as const) {
      const s = await w.as(userId);
      expect((await add(s, id)).status).toBe(refusal);
      expect((await file(s)).status).toBe(404);
      const view = await progress(s, id);
      expect(view.status).toBe(200);
      expect(view.body.data).toMatchObject({ vouchers: null, mayAddVoucher: false });
      const files = await w
        .api()
        .get(`/api/v1/files?entityType=application&entityId=${id}`)
        .set(bearer(s));
      expect(JSON.stringify(files.body)).not.toContain(fileId);
    }
    // the Procurement Team follows the house without its money papers
    const procurement = await progress(await w.as(w.procurement), id);
    expect(procurement.body.data).toMatchObject({ vouchers: null, mayAddVoucher: false });
    expect((await add(await w.as(w.procurement), id)).status).toBe(404);
  });
});

describe('a house after the close of its project', () => {
  it('keeps its progress readable and takes nothing more', async () => {
    const { id } = await houseAtWork();
    const s = await w.as(users.rpmDhaka);
    await write(s, id, {});
    const never = await w.house({ status: 'under_review' });
    await w.h.db.query(`UPDATE applications SET approved_at = NULL WHERE id = $1`, [never.id]);
    for (const app of [id, never.id])
      await w.h.db.query(`UPDATE applications SET status = 'closed' WHERE id = $1`, [app]);
    const view = await progress(s, id);
    expect(view.status).toBe(200);
    expect(view.body.data).toMatchObject({
      status: 'closed',
      mayRecord: false,
      mayStepBack: false,
      mayComplete: false,
    });
    expect(view.body.data.updates).toHaveLength(1);
    const record = await w.api().get(`/api/v1/applications/${id}`).set(bearer(s));
    expect(record.body.data).toMatchObject({ isHouse: true, stagedWork: 'construction' });
    // an application closed without an approval never was a house
    expect((await progress(s, never.id)).status).toBe(404);
    const neverRecord = await w.api().get(`/api/v1/applications/${never.id}`).set(bearer(s));
    expect(neverRecord.body.data).toMatchObject({ isHouse: false, stagedWork: null });
    const refused = await w
      .api()
      .put(`/api/v1/applications/${id}/construction`)
      .set(bearer(s))
      .send({
        clientUuid: randomUUID(),
        stage: 'materials_arrived',
        outcome: 'in_progress',
        on: today(),
        photoCount: 0,
      });
    expect(refused.status).toBe(409);
  });
});
