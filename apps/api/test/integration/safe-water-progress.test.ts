import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld, TUBE_WELLS } from './support/issues.js';

// The work of a tube well, stage by stage: once the first advance is sent, the volunteer who holds
// the application, or an official of its area, writes the state of the stage it stands at, as the
// paid volunteer of a house does. No other volunteer writes it, and the office does not complete
// it as it completes a house: its vouchers settle it.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld(TUBE_WELLS);
  users = w.world.users;
});
afterAll(async () => w.h.close());

const today = () => dhakaDate(w.h.clock.now());
const path = (id: string, rest = '') => `/api/v1/applications/${id}/construction${rest}`;
const read = (s: Session, id: string) => w.api().get(path(id)).set(bearer(s));
const write = (s: Session, id: string, body: object = {}) =>
  w
    .api()
    .put(path(id))
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      stage: 'work_started',
      outcome: 'in_progress',
      on: today(),
      photoCount: 0,
      ...body,
    });
const stageOf = async (id: string) =>
  (
    await w.h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [
      id,
    ])
  ).rows[0]!.stage;

let sent = 0;
/** The first advance of a tube well, recorded by the RPM of its area. */
const advance = async (applicationId: string) => {
  const res = await w
    .api()
    .post(`/api/v1/projects/${w.project}/payments`)
    .set(bearer(await w.as(users.rpmDhaka)))
    .set('Idempotency-Key', randomUUID())
    .send({
      type: 'advance',
      applicationId,
      paidOn: today(),
      amount: '10000.00',
      methodCode: 'bkash',
      transactionId: `WTR${String((sent += 1)).padStart(4, '0')}`,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};
/** An approved tube well in the hands of a general volunteer; its advance sent unless told not to. */
const tubeWell = async (opts: { paid?: boolean } = {}) => {
  const owner = await w.worker('general');
  const { id } = await w.house({ owner: owner.volunteerId });
  if (opts.paid !== false) await advance(id);
  return { id, owner };
};
const tubeWellsOf = async (s: Session) =>
  ((await w.snapshot(s)).construction as { houses: Record<string, unknown>[] }[]).flatMap(
    (c) => c.houses,
  );

describe('the work of a tube well', () => {
  it('waits for the first advance, then takes the updates of its own volunteer stage by stage', async () => {
    const { id, owner } = await tubeWell({ paid: false });
    const s = await w.as(owner.userId);
    expect((await read(s, id)).body.data).toMatchObject({
      currentStage: 'work_started',
      mayRecord: false,
    });
    // its record says what stage by stage work it is, and that it is no house
    const record = await w.api().get(`/api/v1/applications/${id}`).set(bearer(s));
    expect(record.body.data).toMatchObject({ stagedWork: 'advance_voucher', isHouse: false });
    const early = await write(s, id);
    expect(early.status, JSON.stringify(early.body)).toBe(409);
    expect(early.body.error.code).toBe('workflow.guard.payment_recorded');

    await advance(id);
    expect(await stageOf(id)).toBe('fund_sent');
    expect((await read(s, id)).body.data.mayRecord).toBe(true);
    const going = await write(s, id, { comment: 'পাইপ বসানো চলছে' });
    expect(going.status, JSON.stringify(going.body)).toBe(200);
    expect(await stageOf(id)).toBe('work_started');

    const done = await write(s, id, { outcome: 'stage_done', photoCount: 1 });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data).toMatchObject({
      currentStage: 'work_completed',
      // a tube well is settled by its vouchers: the office completes no tube well as it does a house
      mayComplete: false,
      vouchers: null,
      mayAddVoucher: false,
      mayDecideSuccession: false,
    });
    expect(done.body.data.stages).toMatchObject([
      { key: 'work_started', status: 'completed' },
      { key: 'work_completed', status: 'in_progress' },
    ]);
    expect(done.body.data.updates).toMatchObject([
      { stage: 'work_started', outcome: 'stage_done', photoCount: 1, by: { userId: owner.userId } },
      { outcome: 'in_progress', comment: 'পাইপ বসানো চলছে' },
    ]);
    expect(await stageOf(id)).toBe('work_completed');

    // an official of the area writes it too, and reads no completion either
    const rpm = await w.as(users.rpmDhaka);
    const last = await write(rpm, id, {
      stage: 'work_completed',
      outcome: 'stage_done',
      photoCount: 1,
    });
    expect(last.status, JSON.stringify(last.body)).toBe(200);
    expect(last.body.data).toMatchObject({
      currentStage: null,
      mayComplete: false,
      mayRecord: false,
    });
    expect(await stageOf(id)).toBe('work_completed');
  });

  it('refuses a stage out of its order, a finished stage without a photo and a step that is no stage of the work', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    const ahead = await write(s, id, { stage: 'work_completed' });
    expect(ahead.status, JSON.stringify(ahead.body)).toBe(409);
    expect(ahead.body.error.code).toBe('house.stage_not_current');
    // a finished stage announces its photo
    const bare = await write(s, id, { outcome: 'stage_done' });
    expect(bare.status).toBe(422);
    expect(bare.body.error.details).toMatchObject([{ path: 'photoCount' }]);
    for (const stage of ['fund_sent', 'voucher_submitted', 'verified']) {
      const step = await write(s, id, { stage });
      expect(step.status, `${stage}: ${JSON.stringify(step.body)}`).toBe(409);
    }
    expect((await read(s, id)).body.data.updates).toEqual([]);
    expect(await stageOf(id)).toBe('fund_sent');
  });

  it('is written by no other volunteer and by no official of another region', async () => {
    const { id } = await tubeWell();
    const other = await w.worker('general');
    const stranger = await write(await w.as(other.userId), id);
    expect(stranger.status, JSON.stringify(stranger.body)).toBe(404);
    expect((await read(await w.as(other.userId), id)).status).toBe(404);
    expect((await write(await w.as(users.rpmRangpur), id)).status).toBe(404);
    expect((await write(await w.as(users.pm), id)).status).toBe(403);
    expect(await stageOf(id)).toBe('fund_sent');
  });

  it('stops with the work of its volunteer on the project', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    expect((await write(s, id)).status).toBe(200);
    await w.endWork(owner.volunteerId);
    expect((await write(s, id, { outcome: 'stage_done', photoCount: 1 })).status).toBe(404);
  });

  it('raises the issue of a stuck stage in the same step', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    const [set] = (await w.snapshot(s)).construction as { issueTypes: { code: string }[] }[];
    const typeCode = set!.issueTypes[0]!.code;
    const bare = await write(s, id, { outcome: 'blocked' });
    expect(bare.status).toBe(422);
    const stuck = await write(s, id, {
      outcome: 'blocked',
      issue: { typeCode, description: 'পানির স্তর পাওয়া যায়নি' },
    });
    expect(stuck.status, JSON.stringify(stuck.body)).toBe(200);
    expect(stuck.body.data).toMatchObject({ stuckIssueOpen: true, missing: { openIssues: 1 } });
    const issues = await w.h.db.query<{ raised_by: string; status: string }>(
      'SELECT raised_by, status FROM issues WHERE application_id = $1',
      [id],
    );
    expect(issues.rows).toEqual([{ raised_by: owner.userId, status: 'new' }]);
  });

  it('lets its volunteer take an update back on its day and the office move it back', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    const first = await write(s, id);
    const updateId = first.body.data.updates[0].id as string;
    const back = await w
      .api()
      .post(path(id, `/updates/${updateId}/withdraw`))
      .set(bearer(s));
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    // nothing stands any more: the tube well waits at the step its advance opened
    expect(await stageOf(id)).toBe('fund_sent');

    expect((await write(s, id, { outcome: 'stage_done', photoCount: 1 })).status).toBe(200);
    const rpm = await w.as(users.rpmDhaka);
    const version = (await read(rpm, id)).body.data.etag as string;
    const refused = await w
      .api()
      .post(path(id, '/step-back'))
      .set(bearer(s))
      .set('If-Match', version)
      .send({ stage: 'work_started', reason: 'ভুল' });
    expect(refused.status).toBe(403);
    const stepped = await w
      .api()
      .post(path(id, '/step-back'))
      .set(bearer(rpm))
      .set('If-Match', version)
      .send({ stage: 'work_started', reason: 'ছবিতে কাজ শেষ দেখা যায় না' });
    expect(stepped.status, JSON.stringify(stepped.body)).toBe(200);
    expect(stepped.body.data.currentStage).toBe('work_started');
    expect(await stageOf(id)).toBe('fund_sent');
  });

  it('is not completed, and gets no receiver, the way a house is', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    await write(s, id, { outcome: 'stage_done', photoCount: 1 });
    await write(s, id, { stage: 'work_completed', outcome: 'stage_done', photoCount: 1 });
    const rpm = await w.as(users.rpmDhaka);
    const version = (await read(rpm, id)).body.data.etag as string;
    const complete = await w
      .api()
      .post(path(id, '/complete'))
      .set(bearer(rpm))
      .set('If-Match', version)
      .send({});
    expect(complete.status, JSON.stringify(complete.body)).toBe(404);
    const succession = await w
      .api()
      .post(path(id, '/succession'))
      .set(bearer(await w.as(users.pm)))
      .set('If-Match', version)
      .send({ status: 'deceased', outcome: 'not_built', reason: 'মালিক মারা গেছেন' });
    expect(succession.status, JSON.stringify(succession.body)).toBe(404);
    const row = await w.h.db.query<{ status: string }>(
      'SELECT status FROM applications WHERE id = $1',
      [id],
    );
    expect(row.rows[0]!.status).toBe('implementation');
  });
});

describe('a tube well closed with its application', () => {
  it('keeps its progress readable for its volunteer and takes nothing more', async () => {
    const { id, owner } = await tubeWell();
    const s = await w.as(owner.userId);
    expect((await write(s, id, { comment: 'পাইপ বসানো চলছে' })).status).toBe(200);
    const never = await tubeWell({ paid: false });
    await w.h.db.query(`UPDATE applications SET approved_at = NULL WHERE id = $1`, [never.id]);
    for (const app of [id, never.id])
      await w.h.db.query(`UPDATE applications SET status = 'closed' WHERE id = $1`, [app]);

    const view = await read(s, id);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    expect(view.body.data).toMatchObject({ status: 'closed', mayRecord: false });
    expect(view.body.data.updates).toHaveLength(1);
    const late = await write(s, id);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('house.not_in_work');
    expect(await tubeWellsOf(s)).toEqual([]);
    // an application closed without an approval never was work to do stage by stage
    expect((await read(await w.as(never.owner.userId), never.id)).status).toBe(404);
    expect((await read(await w.as(users.rpmDhaka), never.id)).status).toBe(404);
  });
});

describe('the tube wells on the phone and in the office', () => {
  it('gives a volunteer their own tube wells in work, and nobody else theirs', async () => {
    const { id, owner } = await tubeWell();
    const waiting = await tubeWell({ paid: false });
    const s = await w.as(owner.userId);
    const data = await w.snapshot(s);
    expect(data.construction).toHaveLength(1);
    expect(data.construction[0]).toMatchObject({
      projectId: w.project,
      stagedWork: 'advance_voucher',
    });
    expect(data.construction[0].stages.map((x: { key: string }) => x.key)).toEqual([
      'work_started',
      'work_completed',
    ]);
    expect(await tubeWellsOf(s)).toMatchObject([
      {
        applicationId: id,
        currentStage: 'work_started',
        mayRecord: true,
        lastUpdate: null,
        money: { advances: '10000.00', vouchers: '0.00', outstanding: '0.00', returned: false },
      },
    ]);
    // one whose advance has not come is listed and takes no update yet
    expect(await tubeWellsOf(await w.as(waiting.owner.userId))).toMatchObject([
      {
        applicationId: waiting.id,
        mayRecord: false,
        money: { advances: '0.00', vouchers: '0.00', outstanding: '0.00', returned: false },
      },
    ]);
    const other = await w.worker('general');
    expect(await tubeWellsOf(await w.as(other.userId))).toEqual([]);
  });

  it('lists the tube wells of a session for the office, by the stage each stands at', async () => {
    const before = (
      await w
        .api()
        .get(`/api/v1/projects/${w.project}/houses/summary`)
        .set(bearer(await w.as(users.rpmDhaka)))
    ).body.data as { total: number; notStarted: number; ready: number };
    const { id } = await tubeWell();
    const waiting = await tubeWell({ paid: false });
    const rpm = await w.as(users.rpmDhaka);
    const list = await w
      .api()
      .get(`/api/v1/projects/${w.project}/houses?limit=50`)
      .set(bearer(rpm));
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const rows = list.body.data as { id: string; stage: string | null; daee: unknown }[];
    expect(rows.find((r) => r.id === id)).toMatchObject({ stage: 'fund_sent', daee: null });
    expect(rows.find((r) => r.id === waiting.id)).toMatchObject({ stage: null });
    // a tube well lacks a paid volunteer until it is given one, and never a Local দায়ী
    const lacking = async (kind: string) =>
      (
        await w
          .api()
          .get(`/api/v1/projects/${w.project}/houses?limit=50&missing=${kind}`)
          .set(bearer(rpm))
      ).body.data as { id: string }[];
    expect((await lacking('paid_volunteer')).map((r) => r.id)).toContain(id);
    expect(await lacking('local_daee')).toEqual([]);
    const summary = await w
      .api()
      .get(`/api/v1/projects/${w.project}/houses/summary`)
      .set(bearer(rpm));
    expect(summary.status, JSON.stringify(summary.body)).toBe(200);
    expect(summary.body.data).toMatchObject({
      total: before.total + 2,
      // without an advance yet, and with one and no stage begun
      notStarted: before.notStarted + 1,
      ready: before.ready + 1,
    });
    expect(summary.body.data.stages.map((x: { key: string }) => x.key)).toEqual([
      'work_started',
      'work_completed',
    ]);
    expect(
      (
        await w
          .api()
          .get(`/api/v1/projects/${w.project}/houses`)
          .set(bearer(await w.as(users.rpmRangpur)))
      ).body.data,
    ).toEqual([]);
  });
});

describe('the money of the tube wells on the office list', () => {
  /** The well's row as the reader lists it; undefined when the list is closed to them. */
  const row = async (s: Session, id: string) => {
    const list = await w.api().get(`/api/v1/projects/${w.project}/houses?limit=50`).set(bearer(s));
    if (list.status === 404) return undefined;
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    return (list.body.data as { id: string; money: unknown }[]).find((r) => r.id === id);
  };

  it('shows each well its advances, verified vouchers and what is still out, to a ledger reader', async () => {
    const { id } = await tubeWell();
    const waiting = await tubeWell({ paid: false });
    const rpm = await w.as(users.rpmDhaka);
    expect((await row(rpm, id))?.money).toEqual({
      advances: '10000.00',
      vouchersVerified: '0.00',
      outstanding: '0.00',
    });
    expect((await row(rpm, waiting.id))?.money).toEqual({
      advances: '0.00',
      vouchersVerified: '0.00',
      outstanding: '0.00',
    });
  });

  it('carries no money for a reader of the list whose ledger was taken away', async () => {
    const { id } = await tubeWell();
    const executive = users.executive;
    expect((await row(await w.as(executive), id))?.money).not.toBeNull();
    // the panel takes the ledger away from them
    await w.h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
       VALUES ($1, $2, 'ledger.view', 'revoke', 'GLOBAL', 'Test override', $3)`,
      [randomUUID(), executive, users.head],
    );
    const listed = await row(await w.as(executive), id);
    expect(listed).toBeDefined();
    expect(listed!.money).toBeNull();
  });
});

describe('the paid volunteer of a tube well', () => {
  const versionOf = async (id: string) =>
    (
      await w
        .api()
        .get(`/api/v1/applications/${id}`)
        .set(bearer(await w.as(users.monitoring)))
    ).headers.etag as string;
  const give = async (
    s: Session,
    ids: string[],
    people: { paidVolunteerUserId?: string; daeeUserId?: string },
    key = randomUUID(),
  ) =>
    w
      .api()
      .put(`/api/v1/projects/${w.project}/house-workers`)
      .set(bearer(s))
      .set('Idempotency-Key', key)
      .send({
        houses: await Promise.all(
          ids.map(async (applicationId) => ({
            clientUuid: randomUUID(),
            applicationId,
            ifMatch: await versionOf(applicationId),
          })),
        ),
        ...people,
      });
  const held = async (id: string) =>
    (
      await w.h.db.query<{ kind: string; assignee_user_id: string }>(
        `SELECT kind, assignee_user_id FROM work_assignments
          WHERE target_id = $1 AND active_to IS NULL ORDER BY kind`,
        [id],
      )
    ).rows.map((r) => [r.kind, r.assignee_user_id]);

  it('is given to several tube wells at once and then writes their stages beside their own volunteer', async () => {
    const first = await tubeWell();
    const second = await tubeWell({ paid: false });
    const paid = await w.worker('paid');
    const rpm = await w.as(users.rpmDhaka);

    const list = await w
      .api()
      .get(`/api/v1/projects/${w.project}/houses?limit=50`)
      .set(bearer(rpm));
    const rows = list.body.data as { id: string; mayAssignWorkers: boolean }[];
    expect(rows.find((r) => r.id === first.id)?.mayAssignWorkers).toBe(true);
    const candidates = await w
      .api()
      .get(`/api/v1/projects/${w.project}/house-worker-candidates`)
      .query({ houseId: [first.id, second.id] })
      .set(bearer(rpm));
    expect(candidates.status, JSON.stringify(candidates.body)).toBe(200);
    expect(candidates.body.data.daees).toEqual([]);
    expect(candidates.body.data.paidVolunteers).toContainEqual(
      expect.objectContaining({ userId: paid.userId, fits: 2 }),
    );

    const key = randomUUID();
    const given = await give(rpm, [first.id, second.id], { paidVolunteerUserId: paid.userId }, key);
    expect(given.status, JSON.stringify(given.body)).toBe(200);
    // a paid volunteer opens no work: the first advance does
    expect(given.body.data.results).toMatchObject([
      { result: 'done', serverId: first.id, stage: 'fund_sent' },
      { result: 'done', serverId: second.id, stage: null },
    ]);
    expect(await held(first.id)).toEqual([['paid_volunteer', paid.userId]]);
    expect(await stageOf(second.id)).toBeNull();
    const told = await w.h.db.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template_key = 'workers_assigned'`,
      [paid.userId],
    );
    expect(told.rowCount).toBe(1);

    const s = await w.as(paid.userId);
    const onPhone = await tubeWellsOf(s);
    expect(onPhone).toHaveLength(2);
    expect(onPhone).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ applicationId: first.id, mayRecord: true }),
        expect.objectContaining({ applicationId: second.id, mayRecord: false }),
      ]),
    );
    const written = await write(s, first.id, { outcome: 'stage_done', photoCount: 1 });
    expect(written.status, JSON.stringify(written.body)).toBe(200);
    const early = await write(s, second.id);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('workflow.guard.payment_recorded');
    // the tube well's own volunteer goes on writing beside the paid one
    const own = await write(await w.as(first.owner.userId), first.id, {
      stage: 'work_completed',
      comment: 'হাতল বসানো হচ্ছে',
    });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    // a paid volunteer who holds neither reaches neither
    const idle = await w.worker('paid');
    expect(
      (await write(await w.as(idle.userId), first.id, { stage: 'work_completed' })).status,
    ).toBe(404);
  });

  it('takes no Local দায়ী, and no one from an official of another region or a volunteer', async () => {
    const { id, owner } = await tubeWell();
    const daee = await w.worker('local_daee');
    const paid = await w.worker('paid');
    const rpm = await w.as(users.rpmDhaka);
    const refused = await give(rpm, [id], { daeeUserId: daee.userId });
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(refused.body.error.details).toMatchObject([
      { path: 'daeeUserId', code: 'house.daee_not_taken' },
    ]);
    const both = await give(rpm, [id], {
      paidVolunteerUserId: paid.userId,
      daeeUserId: daee.userId,
    });
    expect(both.status).toBe(422);
    expect(await held(id)).toEqual([]);

    const other = await give(await w.as(users.rpmRangpur), [id], {
      paidVolunteerUserId: paid.userId,
    });
    expect(other.status).toBe(404);
    const volunteer = await give(await w.as(owner.userId), [id], {
      paidVolunteerUserId: paid.userId,
    });
    expect(volunteer.status).toBe(403);
    expect(await held(id)).toEqual([]);
    expect(await stageOf(id)).toBe('fund_sent');
  });
});
