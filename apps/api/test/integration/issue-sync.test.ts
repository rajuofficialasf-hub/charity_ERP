import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BENEFICIARY, issueWorld, type IssueWorld } from './support/issues.js';

// A problem told on the site without network: what the phone's data set carries for it, and the
// issue sent later in a batch, with its photo after it.
let w: IssueWorld;
let users: IssueWorld['world']['users'];

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
});
// a case that switches the log off leaves it on for the next one, also when it fails
afterEach(async () => w.issueLog({ enabled: true }));
afterAll(async () => w.h.close());

const record = (target: string | null, payload: object = {}, clientUuid = randomUUID()) => {
  const now = w.h.clock.now().toISOString();
  return {
    clientUuid,
    kind: 'issue_raise',
    ...(target ? { target } : {}),
    projectId: w.project,
    payload: { typeCode: 'material_shortage', description: 'ইট আসেনি', ...payload },
    clientCreatedAt: now,
    clientUpdatedAt: now,
  };
};

describe('what the phone holds to tell a problem', () => {
  it('names the types and only the houses inside the right of the person', async () => {
    const paid = await w.worker('paid');
    const mine = await w.house();
    const other = await w.house();
    await w.hold(paid.userId, mine.id, 'paid_volunteer');
    const data = await w.snapshot(await w.as(paid.userId));
    expect(data.issues).toHaveLength(1);
    const [set] = data.issues;
    expect(set).toMatchObject({ projectId: w.project, photoSource: 'camera_only' });
    expect(set.types.map((t: { code: string }) => t.code)).toContain('material_shortage');
    expect(set.houses).toEqual([
      { applicationId: mine.id, appNo: mine.appNo, beneficiaryName: BENEFICIARY },
    ]);
    expect(JSON.stringify(data.issues)).not.toContain(mine.nid);
    expect(JSON.stringify(data.issues)).not.toContain(other.id);
  });

  it('gives the number without the name to a person who may not open the application', async () => {
    const paid = await w.worker('paid');
    const house = await w.house();
    await w.hold(paid.userId, house.id, 'paid_volunteer');
    await w.h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, 'application.view', 'revoke', 'PROJECT', $3, 'Test override', $4)`,
      [randomUUID(), paid.userId, w.project, users.admin],
    );
    const data = await w.snapshot(await w.as(paid.userId));
    expect(data.issues[0].houses).toEqual([
      { applicationId: house.id, appNo: house.appNo, beneficiaryName: null },
    ]);
  });

  it('holds nothing while the issue log is off, nor for an official', async () => {
    const paid = await w.worker('paid');
    await w.issueLog({ enabled: false });
    expect((await w.snapshot(await w.as(paid.userId))).issues).toEqual([]);
    await w.issueLog({ enabled: true });
    expect((await w.snapshot(await w.as(paid.userId))).issues).toHaveLength(1);
    expect((await w.snapshot(await w.as(users.rpmDhaka))).issues).toEqual([]);
  });
});

describe('an issue sent in a batch', () => {
  it('reaches the log once however often it is sent, and takes its photo afterwards', async () => {
    const daee = await w.worker('local_daee');
    const house = await w.house();
    await w.hold(daee.userId, house.id, 'local_daee');
    const s = await w.as(daee.userId);
    const told = record(house.id);
    const [first] = await w.sync(s, [told]);
    expect(first).toMatchObject({ result: 'synced', status: 'new' });
    const [again] = await w.sync(s, [told]);
    expect(again).toMatchObject({ result: 'synced', serverId: first!.serverId });

    const photo = await w.uploadPhoto(s, first!.serverId!);
    expect(photo.status, JSON.stringify(photo.body)).toBe(201);
    const read = await w.read(await w.as(users.rpmDhaka), first!.serverId!);
    expect(read.body.data).toMatchObject({
      status: 'new',
      description: 'ইট আসেনি',
      raisedBy: { id: daee.userId },
      application: { id: house.id },
      photos: [{ by: { id: daee.userId } }],
    });
    const { rows } = await w.h.db.query('SELECT 1 FROM issues WHERE client_uuid = $1', [
      told.clientUuid,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('takes one about the whole project, and refuses another’s house, a foreign id and a wrong shape alone', async () => {
    const paid = await w.worker('paid');
    const other = await w.worker('paid');
    const house = await w.house();
    await w.hold(other.userId, house.id, 'paid_volunteer');
    const theirs = record(house.id);
    expect((await w.sync(await w.as(other.userId), [theirs]))[0]).toMatchObject({
      result: 'synced',
    });
    const results = await w.sync(await w.as(paid.userId), [
      record(null),
      record(house.id),
      record(null, {}, theirs.clientUuid),
      record(null, { description: ' ' }),
      record(null, { applicationId: house.id }),
      record(null, { typeCode: 'no_such_type' }),
    ]);
    expect(results.map((r) => r.code ?? r.result)).toEqual([
      'synced',
      'sync.not_permitted',
      'sync.not_permitted',
      'validation.failed',
      'validation.failed',
      'validation.failed',
    ]);
  });

  it('says why when the log was switched off meanwhile', async () => {
    const paid = await w.worker('paid');
    const s = await w.as(paid.userId);
    await w.issueLog({ enabled: false });
    expect((await w.sync(s, [record(null)]))[0]).toMatchObject({
      result: 'failed',
      code: 'issue.log_off',
    });
  });
});
