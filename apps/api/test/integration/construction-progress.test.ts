import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { bearer, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The daily progress of a house: its paid volunteer or an official of its area writes the state of
// the stage it stands at; a finished stage opens the next one, a stuck one raises an issue in the
// same step, and what was written by mistake is taken back without leaving the history.
let w: IssueWorld;
let users: IssueWorld['world']['users'];
const DAY = 86_400_000;

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
afterAll(async () => w.h.close());

const today = () => dhakaDate(w.h.clock.now());
const path = (house: string, rest = '') => `/api/v1/applications/${house}/construction${rest}`;
const read = (s: Session, house: string) => w.api().get(path(house)).set(bearer(s));
const write = (s: Session, house: string, body: object = {}) =>
  w
    .api()
    .put(path(house))
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      stage: 'materials_arrived',
      outcome: 'in_progress',
      on: today(),
      photoCount: 0,
      ...body,
    });
const withdraw = (s: Session, house: string, id: string) =>
  w
    .api()
    .post(path(house, `/updates/${id}/withdraw`))
    .set(bearer(s));
const stepBack = async (s: Session, house: string, body: object, ifMatch?: string) => {
  const version =
    ifMatch ?? ((await read(await w.as(users.monitoring), house)).body.data.etag as string);
  return w.api().post(path(house, '/step-back')).set(bearer(s)).set('If-Match', version).send(body);
};
const issue = { typeCode: 'material_shortage', description: 'রড আসেনি' };

/** A house whose work has started, in the hands of its own paid volunteer. */
const started = async (opts: { loc?: IssueWorld['world']['dhaka'] } = {}) => {
  const { id } = await w.house(opts);
  const paid = await w.worker('paid', opts.loc);
  await w.hold(paid.userId, id, 'paid_volunteer');
  const daee = await w.worker('local_daee', opts.loc);
  await w.hold(daee.userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  return { id, paid, daee };
};
const stageOf = async (id: string) =>
  (await w.h.db.query<{ stage: string }>('SELECT stage FROM applications WHERE id = $1', [id]))
    .rows[0]!.stage;
const states = (body: { data: { stages: { key: string; status: string }[] } }) =>
  Object.fromEntries(
    body.data.stages.filter((s) => s.status !== 'pending').map((s) => [s.key, s.status]),
  );
const issuesOf = async (id: string) =>
  (
    await w.h.db.query<{ id: string; description: string; raised_by: string; status: string }>(
      'SELECT id, description, raised_by, status FROM issues WHERE application_id = $1',
      [id],
    )
  ).rows;

describe('writing the progress of a house', () => {
  it('is not written by the volunteer who brought the house, as a tube well is by its own', async () => {
    const owner = await w.worker('general');
    const { id } = await w.house({ owner: owner.volunteerId });
    const paid = await w.worker('paid');
    await w.hold(paid.userId, id, 'paid_volunteer');
    await w.hold((await w.worker('local_daee')).userId, id, 'local_daee');
    await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
    const refused = await write(await w.as(owner.userId), id);
    expect(refused.status, JSON.stringify(refused.body)).toBe(404);
    expect((await read(await w.as(owner.userId), id)).body.data.mayRecord).toBe(false);
  });

  it('records the stage the house stands at and opens the next one when it is done', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const first = await write(s, id, { comment: 'মাটি কাটা চলছে' });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(states(first.body)).toEqual({ materials_arrived: 'in_progress' });
    expect(await stageOf(id)).toBe('materials_arrived');

    const done = await write(s, id, { outcome: 'stage_done', photoCount: 2 });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const keys = done.body.data.stages.map((x: { key: string }) => x.key) as string[];
    expect(done.body.data.currentStage).toBe(keys[1]);
    expect(states(done.body)).toEqual({
      materials_arrived: 'completed',
      [keys[1]!]: 'in_progress',
    });
    expect(await stageOf(id)).toBe(keys[1]);
    expect(done.body.data.updates).toMatchObject([
      {
        stage: 'materials_arrived',
        outcome: 'stage_done',
        photoCount: 2,
        photoFileIds: [],
        on: today(),
      },
      { outcome: 'in_progress', comment: 'মাটি কাটা চলছে', by: { userId: paid.userId } },
    ]);

    const stored = await w.h.db.query(
      `SELECT stage_key, status FROM construction_stages WHERE application_id = $1 ORDER BY started_at`,
      [id],
    );
    expect(stored.rows).toEqual([
      { stage_key: 'materials_arrived', status: 'completed' },
      { stage_key: keys[1], status: 'in_progress' },
    ]);
    const audits = await w.h.db.query<{ new: object }>(
      `SELECT new FROM audit_log WHERE entity_id = $1 AND action = 'stage.progress' ORDER BY created_at, id`,
      [id],
    );
    expect(audits.rows.map((r) => r.new)).toMatchObject([
      { stage: 'materials_arrived', outcome: 'in_progress' },
      { stage: keys[1], updateStage: 'materials_arrived', outcome: 'stage_done', photoCount: 2 },
    ]);
  });

  it('writes the same update once, however often the phone sends it', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const body = { clientUuid: randomUUID(), outcome: 'stage_done', photoCount: 1 };
    const both = await Promise.all([write(s, id, body), write(s, id, body)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const again = await write(s, id, body);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.updates).toHaveLength(1);

    const other = await started();
    const taken = await write(await w.as(other.paid.userId), other.id, body);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('house.update_taken');
  });

  it('refuses a stage the house does not stand at, a finished stage without a photo and a day to come', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const ahead = await write(s, id, { stage: 'roof' });
    expect(ahead.status, JSON.stringify(ahead.body)).toBe(409);
    expect(ahead.body.error.code).toBe('house.stage_not_current');
    const bare = await write(s, id, { outcome: 'stage_done' });
    expect(bare.status).toBe(422);
    expect(bare.body.error.details).toMatchObject([{ path: 'photoCount' }]);
    const tomorrow = await write(s, id, {
      on: dhakaDate(new Date(w.h.clock.now().getTime() + DAY)),
    });
    expect(tomorrow.status).toBe(422);
    expect((await read(s, id)).body.data.updates).toEqual([]);
  });

  it('raises one issue for a stuck stage while it is open, and keeps what is written later', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const silent = await write(s, id, { outcome: 'blocked' });
    expect(silent.status).toBe(422);
    expect(silent.body.error.details).toMatchObject([{ path: 'issue' }]);

    const stuck = await write(s, id, { outcome: 'blocked', issue });
    expect(stuck.status, JSON.stringify(stuck.body)).toBe(200);
    expect(states(stuck.body)).toEqual({ materials_arrived: 'blocked' });
    const [raised] = await issuesOf(id);
    expect(raised).toMatchObject({
      description: 'রড আসেনি',
      raised_by: paid.userId,
      status: 'new',
    });
    expect(await w.told(users.rpmDhaka, 'issue_raised', raised!.id)).toHaveLength(1);

    const still = await write(s, id, {
      outcome: 'blocked',
      issue: { ...issue, description: 'আজও আসেনি' },
    });
    expect(still.status).toBe(200);
    expect(await issuesOf(id)).toHaveLength(1);
    expect(still.body.data.updates[0].comment).toBe('আজও আসেনি');

    // solved: the next time the house is stuck it is a new problem
    await w.h.db.query(
      `UPDATE issues SET status = 'resolved', resolution = 'এসেছে', resolved_by = $2, resolved_at = now() WHERE id = $1`,
      [raised!.id, users.rpmDhaka],
    );
    expect((await write(s, id, { outcome: 'blocked', issue })).status).toBe(200);
    expect(await issuesOf(id)).toHaveLength(2);
  });

  it('writes nothing when the issue of a stuck stage is refused', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const res = await write(s, id, {
      outcome: 'blocked',
      issue: { ...issue, typeCode: 'no_such_type' },
    });
    expect(res.status).toBe(422);
    expect((await read(s, id)).body.data.updates).toEqual([]);
    expect(await issuesOf(id)).toEqual([]);
  });

  it('waits for both people of the house, an active project and a house still at work', async () => {
    const { id } = await w.house();
    const rpm = await w.as(users.rpmDhaka);
    const early = await write(rpm, id);
    expect(early.status, JSON.stringify(early.body)).toBe(409);
    expect((await read(rpm, id)).body.data.mayRecord).toBe(false);

    // the paid volunteer stopped working: the house waits for the next one
    const left = await started();
    await w.h.db.query(
      `UPDATE work_assignments SET active_to = now() WHERE target_id = $1 AND kind = 'paid_volunteer'`,
      [left.id],
    );
    expect((await read(rpm, left.id)).body.data.mayRecord).toBe(false);
    expect((await write(rpm, left.id)).status).toBe(409);

    const done = await started();
    await w.h.db.query(
      `UPDATE applications SET status = 'completed', completed_at = now() WHERE id = $1`,
      [done.id],
    );
    const late = await write(rpm, done.id);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('house.not_in_work');
  });
});

describe('who writes the progress', () => {
  it('lets the paid volunteer of the house and the officials of its area write, and nobody else', async () => {
    const { id, daee } = await started();
    const other = await started();
    const status = async (userId: string) => (await write(await w.as(userId), id)).status;
    expect(await status(users.rpmDhaka)).toBe(200);
    expect(await status(users.executive)).toBe(200);
    expect(await status(other.paid.userId)).toBe(404);
    expect(await status(daee.userId)).toBe(403);
    expect(await status(w.procurement)).toBe(403);
    expect(await status(w.officialDaee)).toBe(403);
    expect(await status(users.rpmRangpur)).toBe(404);
  });

  it('shows the progress to whoever opens the application, with the names for the office alone', async () => {
    const { id, paid } = await started();
    await write(await w.as(users.rpmDhaka), id, { comment: 'অফিস থেকে' });
    const mine = await read(await w.as(paid.userId), id);
    expect(mine.status).toBe(200);
    expect(mine.body.data.updates[0]).toMatchObject({ by: null, mayWithdraw: false });
    expect(mine.body.data).toMatchObject({ mayRecord: true, mayStepBack: false });
    const office = await read(await w.as(w.procurement), id);
    expect(office.status).toBe(200);
    expect(office.body.data.updates[0].by.userId).toBe(users.rpmDhaka);
    expect(office.body.data).toMatchObject({ mayRecord: false, mayStepBack: false });
    expect((await read(await w.as(users.rpmRangpur), id)).status).toBe(404);
  });
});

describe('taking progress back', () => {
  it('takes back the own latest update of the same day, which stays in the history', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const done = await write(s, id, { outcome: 'stage_done', photoCount: 1 });
    const update = done.body.data.updates[0] as { id: string; mayWithdraw: boolean };
    expect(update.mayWithdraw).toBe(true);
    const foreign = await withdraw(await w.as(users.rpmDhaka), id, update.id);
    expect(foreign.status).toBe(403);

    const back = await withdraw(s, id, update.id);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data.currentStage).toBe('materials_arrived');
    expect(back.body.data.updates).toMatchObject([
      { id: update.id, withdrawn: { by: { userId: paid.userId }, reason: null } },
    ]);
    expect(await stageOf(id)).toBe('worker_assigned');
    expect((await withdraw(s, id, update.id)).status).toBe(200);
    expect((await withdraw(s, id, randomUUID())).status).toBe(404);
  });

  it('refuses an update after a later one, and one of an earlier day', async () => {
    const { id, paid } = await started();
    let s = await w.as(paid.userId);
    const first = (await write(s, id)).body.data.updates[0].id as string;
    const second = (await write(s, id)).body.data.updates[0].id as string;
    const older = await withdraw(s, id, first);
    expect(older.status).toBe(409);
    expect(older.body.error.code).toBe('house.withdraw_not_latest');
    w.h.clock.advance(DAY);
    s = await w.as(paid.userId);
    const late = await withdraw(s, id, second);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('house.withdraw_day_over');
    expect((await read(s, id)).body.data.updates[0].mayWithdraw).toBe(false);
  });

  it('lets an official move the house back to a finished stage with the reason', async () => {
    const { id, paid } = await started();
    const s = await w.as(paid.userId);
    const keys = (await read(s, id)).body.data.stages.map(
      (x: { key: string }) => x.key,
    ) as string[];
    for (const stage of keys.slice(0, 2))
      expect((await write(s, id, { stage, outcome: 'stage_done', photoCount: 1 })).status).toBe(
        200,
      );
    await write(s, id, { stage: keys[2] });

    expect((await stepBack(s, id, { stage: keys[0], reason: 'ভুল' })).status).toBe(403);
    const rpm = await w.as(users.rpmDhaka);
    expect((await stepBack(rpm, id, { stage: keys[0] })).status).toBe(422);
    expect((await stepBack(rpm, id, { stage: keys[2], reason: 'ভুল' })).body.error.code).toBe(
      'house.stage_not_done',
    );
    expect((await stepBack(rpm, id, { stage: keys[0], reason: 'ভুল' }, '"old"')).status).toBe(412);

    const back = await stepBack(rpm, id, { stage: keys[1], reason: 'দেয়াল বাঁকা' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data.currentStage).toBe(keys[1]);
    expect(states(back.body)).toEqual({ [keys[0]!]: 'completed', [keys[1]!]: 'in_progress' });
    expect(await stageOf(id)).toBe(keys[1]);
    expect(back.body.data.updates).toHaveLength(3);
    expect(back.body.data.updates[1].withdrawn).toMatchObject({ reason: 'দেয়াল বাঁকা' });
    expect(back.body.data.updates[2].withdrawn).toBeNull();
    const audit = await w.h.db.query(
      `SELECT reason FROM audit_log WHERE entity_id = $1 AND action = 'stage.stepped_back'`,
      [id],
    );
    expect(audit.rows).toEqual([{ reason: 'দেয়াল বাঁকা' }]);
  });
});

describe('the issue log of a house project', () => {
  it('cannot be switched off, because a stuck house tells its problem there', async () => {
    const s = await w.as(users.pm);
    const components = await w.api().get(`/api/v1/projects/${w.project}/components`).set(bearer(s));
    const log = (components.body.data as { componentKey: string; etag: string }[]).find(
      (c) => c.componentKey === 'issue_log',
    )!;
    const res = await w
      .api()
      .patch(`/api/v1/projects/${w.project}/components/issue_log`)
      .set(bearer(s))
      .set('If-Match', log.etag)
      .send({ enabled: false });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error.code).toBe('project.issue_log_needed');
  });

  it('closed with its project, it takes no more progress', async () => {
    const { id } = await started();
    await w.h.db.query(`UPDATE projects SET status = 'closed', closed_at = now() WHERE id = $1`, [
      w.project,
    ]);
    const s = await w.as(users.rpmDhaka);
    const res = await write(s, id);
    expect(res.status).toBe(409);
    expect((await read(s, id)).body.data.mayRecord).toBe(false);
    await w.h.db.query(`UPDATE projects SET status = 'active', closed_at = NULL WHERE id = $1`, [
      w.project,
    ]);
  });
});
