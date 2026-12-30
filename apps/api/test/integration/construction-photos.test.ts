import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { houseState } from '../../src/applications/construction-state.js';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The photos of a house's stages: who adds one to an update, when it is too late, who reads it,
// and which of them count when the house is to be completed.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
afterAll(async () => w.h.close());

const started = async () => {
  const { id } = await w.house();
  const paid = await w.worker('paid');
  await w.hold(paid.userId, id, 'paid_volunteer');
  const daee = await w.worker('local_daee');
  await w.hold(daee.userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  return { id, paid, daee };
};
const path = (house: string, rest = '') => `/api/v1/applications/${house}/construction${rest}`;
/** The id of the update just written. */
const done = async (s: Session, house: string, stage = 'materials_arrived', photoCount = 1) => {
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
const upload = (s: Session, update: string, over: object = {}) =>
  w.uploadPhoto(s, update, 'construction_proof', {
    kind: 'construction_proof',
    entityType: 'activity',
    ...over,
  });
const open = (s: Session, fileId: string) => w.api().get(`/api/v1/files/${fileId}`).set(bearer(s));
const state = (id: string) => houseState(w.h.container.prisma, { id, projectId: w.project });

describe('a photo of a stage', () => {
  it('comes from the writer or an official of the area, and no one else', async () => {
    const { id, paid, daee } = await started();
    const writer = await w.as(paid.userId);
    const update = await done(writer, id, undefined, 2);

    const sent = await upload(writer, update);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect((await upload(await w.as(users.rpmDhaka), update)).status).toBe(201);

    const other = await w.worker('paid');
    expect((await upload(await w.as(other.userId), update)).status).toBe(404);
    expect((await upload(await w.as(users.rpmRangpur), update)).status).toBe(404);
    expect((await upload(await w.as(daee.userId), update)).status).toBe(404);
    expect((await upload(await w.as(w.officialDaee), update)).status).toBe(403);

    const house = await w.api().get(path(id)).set(bearer(writer));
    expect(house.body.data.updates[0].photoFileIds).toHaveLength(2);
  });

  it('is of its own kind, on an update of a house alone', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const update = await done(s, id);
    expect(
      (
        await w.uploadPhoto(s, update, 'other', {
          kind: 'construction_proof',
          entityType: 'activity',
        })
      ).status,
    ).toBe(422);
    const rpm = await w.as(users.rpmDhaka);
    expect((await upload(rpm, update, { kind: 'visit_photo' })).status).toBe(422);
    // never on the house at large, where no update and no completion would guard it
    const loose = await w.uploadPhoto(s, id, 'construction_proof', {
      kind: 'construction_proof',
      entityType: 'application',
    });
    expect([loose.status, loose.body.error.code]).toEqual([422, 'file.kind_not_allowed']);
  });

  it('is refused once the update is taken back or the house completed', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const wrong = await done(s, id);
    const back = await w
      .api()
      .post(path(id, `/updates/${wrong}/withdraw`))
      .set(bearer(s));
    expect(back.status).toBe(200);
    const late = await upload(s, wrong);
    expect([late.status, late.body.error.code]).toEqual([409, 'house.update_withdrawn']);

    const right = await done(s, id);
    await w.h.db.query(`UPDATE applications SET status = 'completed' WHERE id = $1`, [id]);
    const after = await upload(s, right);
    expect([after.status, after.body.error.code]).toEqual([409, 'house.not_in_work']);
  });

  it('is read by the people who open the house, and no one else', async () => {
    const { id, paid, daee } = await started();
    const writer = await w.as(paid.userId);
    const fileId = (await upload(writer, await done(writer, id))).body.data.id as string;
    for (const reader of [paid.userId, daee.userId, users.rpmDhaka, users.pm, w.procurement])
      expect((await open(await w.as(reader), fileId)).status).toBe(200);
    const otherDaee = await w.worker('local_daee');
    for (const stranger of [otherDaee.userId, users.rpmRangpur, users.outsider])
      expect((await open(await w.as(stranger), fileId)).status).toBe(404);
  });
});

describe('the photos that count', () => {
  it('tells a stage without its photo, and a photo still on the phone', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const update = await done(s, id, undefined, 2);
    expect(await state(id)).toMatchObject({ withoutPhoto: ['materials_arrived'], waiting: 2 });
    await upload(s, update);
    expect(await state(id)).toMatchObject({ withoutPhoto: [], waiting: 1 });
    await upload(s, update);
    expect(await state(id)).toMatchObject({
      withoutPhoto: [],
      waiting: 0,
      progress: { current: 'earth_filling' },
    });
  });

  it('leaves out the photos of an update taken back', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const wrong = await done(s, id);
    await upload(s, wrong);
    await w
      .api()
      .post(path(id, `/updates/${wrong}/withdraw`))
      .set(bearer(s));
    await done(s, id);
    expect(await state(id)).toMatchObject({ withoutPhoto: ['materials_arrived'], waiting: 1 });
  });
});

describe("a house's paid volunteer and the vouchers", () => {
  it('gives no voucher on the house, through the route or the phone, and nothing is booked', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const direct = await w
      .api()
      .post(`/api/v1/projects/${w.project}/vouchers`)
      .set(bearer(s))
      .send({ applicationId: id, kind: 'purchase', amount: '5000.00', clientUuid: randomUUID() });
    expect(direct.status, JSON.stringify(direct.body)).toBe(404);

    const now = w.h.clock.now().toISOString();
    const [result] = await w.sync(s, [
      {
        clientUuid: randomUUID(),
        kind: 'evidence_voucher',
        target: id,
        projectId: w.project,
        payload: { amount: '5000.00' },
        clientCreatedAt: now,
        clientUpdatedAt: now,
      },
    ]);
    expect(result!.result).not.toBe('synced');

    const counts = await w.h.db.query<{ vouchers: number; ledger: number }>(
      `SELECT (SELECT count(*)::int FROM vouchers WHERE application_id = $1) AS vouchers,
              (SELECT count(*)::int FROM budget_ledger
                WHERE application_id = $1 AND bucket = 'voucher_submitted') AS ledger`,
      [id],
    );
    expect(counts.rows[0]).toEqual({ vouchers: 0, ledger: 0 });
  });
});
