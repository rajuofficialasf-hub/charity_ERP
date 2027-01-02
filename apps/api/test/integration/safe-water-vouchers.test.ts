import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';

// The vouchers of a tube well: its volunteer adds them from the first advance on, each with its
// photo. Once every stage of the work is done and a voucher with its photo is in, the statement
// is sent and the officials who verify hear of it; they decide each voucher on its own, at any
// stage of the work, never one they added, and one sent back is answered by a new one.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld(TUBE_WELLS);
  users = w.world.users;
});
afterAll(async () => w.h.close());

const today = () => dhakaDate(w.h.clock.now());
const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
  w.api()[method](`/api/v1${path}`).set(bearer(s));

let sent = 0;
const advance = async (applicationId: string) => {
  const res = await at(await w.as(users.rpmDhaka), 'post', `/projects/${w.project}/payments`)
    .set('Idempotency-Key', randomUUID())
    .send({
      type: 'advance',
      applicationId,
      paidOn: today(),
      amount: '10000.00',
      methodCode: 'bkash',
      transactionId: `WTV${String((sent += 1)).padStart(4, '0')}`,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};
/** An approved tube well in the hands of a general volunteer; its advance sent unless told not to. */
const tubeWell = async (opts: { paid?: boolean } = {}) => {
  const owner = await w.worker('general');
  const { id } = await w.house({ owner: owner.volunteerId });
  if (opts.paid !== false) await advance(id);
  return { id, owner, s: await w.as(owner.userId) };
};
const stage = (s: Session, id: string, key: string) =>
  at(s, 'put', `/applications/${id}/construction`).send({
    clientUuid: randomUUID(),
    stage: key,
    outcome: 'stage_done',
    on: today(),
    photoCount: 1,
  });
/** Marks both stages of the work done. */
const finishWork = async (s: Session, id: string) => {
  for (const key of ['work_started', 'work_completed']) {
    const res = await stage(s, id, key);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
};
const voucher = (s: Session, id: string, amount = '4000.00') =>
  at(s, 'post', `/projects/${w.project}/vouchers`).send({
    applicationId: id,
    kind: 'purchase',
    amount,
    clientUuid: randomUUID(),
  });
const voucherPhoto = (s: Session, voucherId: string) =>
  w.uploadPhoto(s, voucherId, 'voucher', { kind: 'voucher', entityType: 'voucher' });
/** A voucher with its photo, added by this person. */
const voucherWithPhoto = async (s: Session, id: string, amount?: string) => {
  const v = await voucher(s, id, amount);
  expect(v.status, JSON.stringify(v.body)).toBe(201);
  const p = await voucherPhoto(s, v.body.data.id);
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  return v.body.data.id as string;
};
const evidence = (s: Session, id: string) => at(s, 'get', `/applications/${id}/evidence`);
const etagOf = async (s: Session, id: string) =>
  (await at(s, 'get', `/applications/${id}`)).headers.etag as string;
const verifyItem = async (s: Session, id: string, itemId: string) =>
  at(s, 'post', `/applications/${id}/evidence/${itemId}/verify`)
    .set('If-Match', await etagOf(await w.as(users.monitoring), id))
    .send({});
const returnItem = async (s: Session, id: string, itemId: string, reason = 'ছবি ঝাপসা') =>
  at(s, 'post', `/applications/${id}/evidence/${itemId}/return`)
    .set('If-Match', await etagOf(await w.as(users.monitoring), id))
    .send({ reason });
const stageOf = async (id: string) =>
  (
    await w.h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [
      id,
    ])
  ).rows[0]!.stage;
const notices = async (userId: string) =>
  (
    await w.h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications
        WHERE user_id = $1 AND template_key = 'statement_submitted'`,
      [userId],
    )
  ).rows[0]!.n;
/** Whether the caller's list marks this application as having something sent back. */
const returnedOnList = async (s: Session, id: string, own: boolean): Promise<boolean> => {
  const path = own ? '/me/applications' : `/projects/${w.project}/applications`;
  const res = await at(s, 'get', `${path}?limit=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const found = res.body.data.find((r: { id: string }) => r.id === id);
  expect(found, 'the application on the list').toBeDefined();
  return found.evidenceReturned;
};
const ledger = async (id: string, bucket: string) =>
  (
    await w.h.db.query<{ total: string }>(
      `SELECT coalesce(sum(amount), 0)::text AS total FROM budget_ledger
        WHERE application_id = $1 AND bucket = $2`,
      [id, bucket],
    )
  ).rows[0]!.total;

describe('the vouchers of a tube well', () => {
  it('are taken from the first advance on, and leave the stage alone while the work goes on', async () => {
    const { id, s } = await tubeWell({ paid: false });
    const early = await voucher(s, id);
    expect(early.status, JSON.stringify(early.body)).toBe(409);
    expect(early.body.error.code).toBe('evidence.no_advance');

    await advance(id);
    await voucherWithPhoto(s, id, '4000.00');
    expect(await stageOf(id)).toBe('fund_sent');
    expect((await stage(s, id, 'work_started')).status).toBe(200);
    await voucherWithPhoto(s, id, '2500.50');
    expect(await stageOf(id)).toBe('work_completed');

    const view = await evidence(s, id);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    expect(view.body.data).toMatchObject({
      stage: 'work_completed',
      paid: null,
      placard: null,
      vouchersTotal: '6500.50',
      difference: null,
      photosComplete: true,
      maySubmit: true,
      mayComplete: false,
      locked: false,
    });
    expect(view.body.data.vouchers).toHaveLength(2);
    expect(view.body.data.vouchers[0]).toMatchObject({ mayVerify: false, mayReturn: false });
    // a tube well takes no placard
    const placard = await at(s, 'post', `/applications/${id}/evidence/placard`).send({
      clientUuid: randomUUID(),
    });
    expect(placard.status).toBe(409);
    expect(await ledger(id, 'voucher_submitted')).toBe('6500.50');
  });

  it('are sent as the statement once every stage is done and a voucher with its photo is in', async () => {
    const before = await notices(users.rpmDhaka);
    // the work first, the photo of the voucher last
    const first = await tubeWell();
    await finishWork(first.s, first.id);
    expect(await stageOf(first.id)).toBe('work_completed');
    const v = await voucher(first.s, first.id);
    expect(v.status).toBe(201);
    expect(await stageOf(first.id)).toBe('work_completed');
    expect((await voucherPhoto(first.s, v.body.data.id)).status).toBe(201);
    expect(await stageOf(first.id)).toBe('voucher_submitted');
    expect(await notices(users.rpmDhaka)).toBe(before + 1);
    expect(await notices(users.executive)).toBeGreaterThan(0);
    expect(await notices(users.rpmRangpur)).toBe(0);

    // the voucher first, the last stage last
    const second = await tubeWell();
    await voucherWithPhoto(second.s, second.id);
    await finishWork(second.s, second.id);
    expect(await stageOf(second.id)).toBe('voucher_submitted');
    expect(await notices(users.rpmDhaka)).toBe(before + 2);
    // one more voucher on a statement already sent moves nothing and tells nobody again
    await voucherWithPhoto(second.s, second.id, '1200.00');
    expect(await stageOf(second.id)).toBe('voucher_submitted');
    expect(await notices(users.rpmDhaka)).toBe(before + 2);
    const sentView = (await evidence(await w.as(users.rpmDhaka), second.id)).body.data;
    expect(sentView.vouchers[0]).toMatchObject({ mayVerify: true, mayReturn: true });
  });

  it('are sent again when the work, moved back by the office, is done again', async () => {
    const { id, s, owner } = await tubeWell();
    await voucherWithPhoto(s, id);
    await finishWork(s, id);
    expect(await stageOf(id)).toBe('voucher_submitted');
    const rpm = await w.as(users.rpmDhaka);
    const before = await notices(users.rpmDhaka);
    const version = (await at(rpm, 'get', `/applications/${id}/construction`)).body.data
      .etag as string;
    const back = await at(rpm, 'post', `/applications/${id}/construction/step-back`)
      .set('If-Match', version)
      .send({ stage: 'work_completed', reason: 'কলের ছবি স্পষ্ট নয়' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await stageOf(id)).toBe('work_completed');
    // the tube well is not completed while its work is open again; its voucher is still decided
    // where the work stands, as the vouchers of work that stops must be
    const early = await at(rpm, 'post', `/applications/${id}/evidence/complete`)
      .set('If-Match', await etagOf(await w.as(users.monitoring), id))
      .send({});
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('evidence.statement_not_sent');
    const voucherId = (await evidence(rpm, id)).body.data.vouchers[0].id as string;
    expect((await verifyItem(rpm, id, voucherId)).status).toBe(200);
    // the same news about one tube well within a quarter of an hour is told once
    w.h.clock.advance(16 * 60 * 1000);
    expect((await stage(await w.as(owner.userId), id, 'work_completed')).status).toBe(200);
    expect(await stageOf(id)).toBe('voucher_submitted');
    expect(await notices(users.rpmDhaka)).toBe(before + 1);
  });

  it('are decided one by one: a verified one locks, one sent back leaves the total and is answered by a new one', async () => {
    const { id, s, owner } = await tubeWell();
    const kept = await voucherWithPhoto(s, id, '4000.00');
    const blurred = await voucherWithPhoto(s, id, '1500.00');
    await finishWork(s, id);
    const rpm = await w.as(users.rpmDhaka);

    const verified = await verifyItem(rpm, id, kept);
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    expect(await ledger(id, 'voucher_verified')).toBe('4000.00');
    const returned = await returnItem(rpm, id, blurred);
    expect(returned.status, JSON.stringify(returned.body)).toBe(200);
    expect(returned.body.data).toMatchObject({
      vouchersTotal: '4000.00',
      toResend: { placard: false, vouchers: 1 },
    });
    expect(await ledger(id, 'voucher_submitted')).toBe('4000.00');
    // what is decided is held as it is
    expect((await voucherPhoto(s, blurred)).status).toBe(409);
    expect((await verifyItem(rpm, id, blurred)).status).toBe(409);
    const told = await w.h.db.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template_key = 'voucher_returned'`,
      [owner.userId],
    );
    expect(told.rowCount).toBe(1);
    // both lists say that something came back, until it is answered
    expect(await returnedOnList(s, id, true)).toBe(true);
    expect(await returnedOnList(rpm, id, false)).toBe(true);

    const before = await notices(users.rpmDhaka);
    w.h.clock.advance(1000);
    const again = await voucherWithPhoto(s, id, '1500.00');
    expect(await stageOf(id)).toBe('voucher_submitted');
    expect(await notices(users.rpmDhaka)).toBe(before + 1);
    const view = (await evidence(rpm, id)).body.data;
    expect(view).toMatchObject({ vouchersTotal: '5500.00', toResend: { vouchers: 0 } });
    expect(await returnedOnList(s, id, true)).toBe(false);
    expect(view.vouchers.map((x: { id: string; status: string }) => [x.id, x.status])).toEqual([
      [kept, 'verified'],
      [blurred, 'rejected'],
      [again, 'submitted'],
    ]);
    // the generic verification of a voucher is not the way on a tube well
    const generic = await at(rpm, 'post', `/vouchers/${again}/verify`).send({});
    expect(generic.status).toBe(409);
    expect(generic.body.error.code).toBe('evidence.verify_on_application');
  });

  it('are decided by nobody who added them, and by no volunteer', async () => {
    const { id, s } = await tubeWell();
    const own = await voucherWithPhoto(s, id);
    const executive = await w.as(users.executive);
    const byOffice = await voucherWithPhoto(executive, id, '900.00');
    await finishWork(s, id);
    expect(await stageOf(id)).toBe('voucher_submitted');

    const self = await verifyItem(executive, id, byOffice);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('evidence.own_evidence');
    expect((await returnItem(executive, id, byOffice)).status).toBe(403);
    expect((await verifyItem(s, id, own)).status).toBe(403);
    expect((await returnItem(s, id, own)).status).toBe(403);
    // another official decides both
    const rpm = await w.as(users.rpmDhaka);
    expect((await verifyItem(rpm, id, byOffice)).status).toBe(200);
    expect((await verifyItem(executive, id, own)).status).toBe(200);
  });

  it('stay out of reach of another region and of another volunteer', async () => {
    const { id, s } = await tubeWell();
    const voucherId = await voucherWithPhoto(s, id);
    await finishWork(s, id);
    const other = await w.as(users.rpmRangpur);
    expect((await evidence(other, id)).status).toBe(404);
    expect((await verifyItem(other, id, voucherId)).status).toBe(404);
    expect((await returnItem(other, id, voucherId)).status).toBe(404);
    expect((await voucher(other, id)).status).toBe(404);
    const photos = (await evidence(s, id)).body.data.vouchers[0].photos as string[];
    expect(photos).toHaveLength(1);
    expect((await at(other, 'get', `/files/${photos[0]}`)).status).toBe(404);
    expect((await at(await w.as(users.rpmDhaka), 'get', `/files/${photos[0]}`)).status).toBe(200);

    const stranger = await tubeWell();
    expect((await evidence(stranger.s, id)).status).toBe(404);
    expect((await voucher(stranger.s, id)).status).toBe(404);
    const open = await voucher(s, id, '300.00');
    expect(open.status).toBe(201);
    expect((await voucherPhoto(stranger.s, open.body.data.id)).status).toBe(404);
    // a voucher of another tube well is no item of this one
    const theirs = await voucherWithPhoto(stranger.s, stranger.id);
    expect((await verifyItem(await w.as(users.rpmDhaka), id, theirs)).status).toBe(404);
  });

  it('are closed once the tube well is verified, and on a project that is not running', async () => {
    const { id, s } = await tubeWell();
    const voucherId = await voucherWithPhoto(s, id);
    await finishWork(s, id);
    await w.h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [w.project]);
    try {
      const stopped = await verifyItem(await w.as(users.rpmDhaka), id, voucherId);
      expect(stopped.status).toBe(409);
      expect(stopped.body.error.code).toBe('workflow.guard.project_active');
    } finally {
      await w.h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [w.project]);
    }
    // work that ended without a verification takes no voucher and no decision either
    await w.h.db.query(`UPDATE applications SET status = 'closed' WHERE id = $1`, [id]);
    try {
      const rpm = await w.as(users.rpmDhaka);
      const added = await voucher(s, id);
      expect(added.status, JSON.stringify(added.body)).toBe(409);
      expect(added.body.error.code).toBe('voucher.application_not_approved');
      const decided = await verifyItem(rpm, id, voucherId);
      expect(decided.status, JSON.stringify(decided.body)).toBe(409);
      expect(decided.body.error.code).toBe('evidence.locked');
      expect((await evidence(rpm, id)).body.data).toMatchObject({
        maySubmit: false,
        vouchers: [{ mayVerify: false, mayReturn: false }],
      });
    } finally {
      await w.h.db.query(`UPDATE applications SET status = 'implementation' WHERE id = $1`, [id]);
    }
    await w.h.db.query(`UPDATE applications SET stage = 'verified' WHERE id = $1`, [id]);
    const late = await voucher(s, id);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('evidence.locked');
    expect((await evidence(s, id)).body.data).toMatchObject({ locked: true, maySubmit: false });
  });
});

describe('the paid volunteer of a tube well', () => {
  /** A tube well brought by one volunteer and given to a paid volunteer, its advance sent. */
  const heldWell = async () => {
    const well = await tubeWell();
    const paid = await w.worker('paid');
    await w.hold(paid.userId, well.id, 'paid_volunteer');
    return { ...well, paid, ps: await w.as(paid.userId) };
  };

  it('gives the vouchers of a well they did not bring, with their photos, and may send more', async () => {
    const { id, ps } = await heldWell();
    const before = (await evidence(ps, id)).body.data;
    expect(before).toMatchObject({ maySubmit: true });
    // the advances the vouchers stand against, which the person's phone already shows
    expect(before.settlement.advances).toBe('10000.00');
    await voucherWithPhoto(ps, id, '3000.00');
    const view = await evidence(ps, id);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    expect(view.body.data.vouchersTotal).toBe('3000.00');
    expect(await ledger(id, 'voucher_submitted')).toBe('3000.00');
  });

  it('leaves the volunteer who brought the well giving its vouchers too', async () => {
    const { id, s, ps } = await heldWell();
    await voucherWithPhoto(s, id, '1000.00');
    await voucherWithPhoto(ps, id, '2000.00');
    expect((await evidence(s, id)).body.data.vouchersTotal).toBe('3000.00');
  });

  it('finds on the phone a voucher sent back on the well they hold', async () => {
    const { id, ps } = await heldWell();
    const moneyOf = async () =>
      (
        ((await w.snapshot(ps)).construction as { houses: Record<string, unknown>[] }[])
          .flatMap((c) => c.houses)
          .find((h) => h.applicationId === id)!.money as Record<string, unknown>
      ).returned;
    const item = await voucherWithPhoto(ps, id, '2000.00');
    expect(await moneyOf()).toBe(false);
    expect((await returnItem(await w.as(users.monitoring), id, item)).status).toBe(200);
    expect(await moneyOf()).toBe(true);
  });

  it('gives them from the phone too, through the sync', async () => {
    const { id, ps } = await heldWell();
    const now = w.h.clock.now().toISOString();
    const [result] = await w.sync(ps, [
      {
        clientUuid: randomUUID(),
        kind: 'evidence_voucher',
        target: id,
        projectId: w.project,
        payload: { amount: '1500.00' },
        clientCreatedAt: now,
        clientUpdatedAt: now,
      },
    ]);
    expect(result).toMatchObject({ result: 'synced', status: 'submitted' });
  });

  it('adds no photo to a voucher they sent once the well is no longer theirs', async () => {
    const { id, ps, paid } = await heldWell();
    const sent = await voucher(ps, id, '500.00');
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    await w.h.db.query(
      `UPDATE work_assignments SET active_to = now()
        WHERE target_id = $1 AND assignee_user_id = $2 AND active_to IS NULL`,
      [id, paid.userId],
    );
    expect((await voucherPhoto(ps, sent.body.data.id)).status).toBe(404);
  });

  it('reads no vouchers of a well held by another paid volunteer', async () => {
    const { id, ps } = await heldWell();
    await voucherWithPhoto(ps, id, '2500.00');
    const other = await heldWell();
    const read = await evidence(other.ps, id);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.data).toMatchObject({ vouchers: [], vouchersTotal: '0.00', settlement: null });
    // the office still reads them
    const office = await evidence(await w.as(users.monitoring), id);
    expect(office.body.data.vouchersTotal).toBe('2500.00');
  });

  it('gives none on a well held by another paid volunteer, or once their work there ended', async () => {
    const { id } = await heldWell();
    const other = await heldWell();
    const refused = await voucher(other.ps, id);
    expect(refused.status, JSON.stringify(refused.body)).toBe(404);
    const theirs = await voucherWithPhoto(other.ps, other.id);
    expect((await voucherPhoto((await heldWell()).ps, theirs)).status).toBe(404);

    const ended = await heldWell();
    await w.endWork(ended.paid.volunteerId);
    // with their work ended the person holds none of the project's permissions
    const late = await voucher(ended.ps, ended.id);
    expect(late.status, JSON.stringify(late.body)).toBe(403);
    expect(await ledger(ended.id, 'voucher_submitted')).toBe('0');
  });
});
