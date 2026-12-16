import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { account, bearer, login, type Session } from './support/auth-app.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The owner of a house dies or moves away while it is built: whoever gives the final approval
// decides with a reason who in the family receives it, and the same application goes on, or
// closes it as not built at no cost.
let w: IssueWorld;
let users: IssueWorld['world']['users'];
const REASON = 'পরিবারের সঙ্গে কথা বলে ঠিক করা হয়েছে';

beforeAll(async () => {
  w = await issueWorld();
  users = w.world.users;
  await w.h.db.query('UPDATE projects SET cost_per_beneficiary = 250000 WHERE id = $1', [
    w.project,
  ]);
  for (const [code, bn, en] of [
    ['spouse', 'স্বামী/স্ত্রী', 'Spouse'],
    ['self', 'নিজে', 'Self'],
    ['son', 'ছেলে', 'Son'],
  ])
    await w.h.db.query(
      `INSERT INTO reference_lists (id, list_key, code, label_bn, label_en)
       VALUES ($1, 'relationship', $2, $3, $4) ON CONFLICT DO NOTHING`,
      [randomUUID(), code, bn, en],
    );
});
afterAll(async () => w.h.close());

const path = (house: string, rest = '') => `/api/v1/applications/${house}/construction${rest}`;
const read = async (s: Session, house: string) => {
  const res = await w.api().get(path(house)).set(bearer(s));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};
/** A house at work with its first stage done, and one member in its owner's family. */
const atWork = async (owner?: string) => {
  const { id } = await w.house({ owner });
  const paid = await w.worker('paid');
  await w.hold(paid.userId, id, 'paid_volunteer');
  await w.hold((await w.worker('local_daee')).userId, id, 'local_daee');
  await w.h.db.query(`UPDATE applications SET stage = 'worker_assigned' WHERE id = $1`, [id]);
  const wrote = await w
    .api()
    .put(path(id))
    .set(bearer(await w.as(users.rpmDhaka)))
    .send({
      clientUuid: randomUUID(),
      stage: 'materials_arrived',
      outcome: 'stage_done',
      on: dhakaDate(w.h.clock.now()),
      photoCount: 1,
    });
  expect(wrote.status, JSON.stringify(wrote.body)).toBe(200);
  const [row] = (
    await w.h.db.query<{ beneficiary_id: string }>(
      'SELECT beneficiary_id FROM applications WHERE id = $1',
      [id],
    )
  ).rows;
  const person = row!.beneficiary_id;
  const member = randomUUID();
  await w.h.db.query(
    `INSERT INTO beneficiary_family_members (id, beneficiary_id, name, relationship_code)
     VALUES ($1, $2, 'সালমা খাতুন', 'spouse')`,
    [member, person],
  );
  return { id, person, member, paid };
};
const decide = async (s: Session, house: string, body: object, ifMatch?: string) =>
  w
    .api()
    .post(path(house, '/succession'))
    .set(bearer(s))
    .set('If-Match', ifMatch ?? (await read(await w.as(users.monitoring), house)).etag)
    .send({ status: 'deceased', reason: REASON, ...body });
const applicationRow = async (house: string) =>
  (
    await w.h.db.query<{ status: string; outcome: string | null; stage: string | null }>(
      'SELECT status, outcome, stage FROM applications WHERE id = $1',
      [house],
    )
  ).rows[0];
const profileStatus = async (person: string) =>
  (
    await w.h.db.query<{ status: string }>('SELECT status FROM beneficiaries WHERE id = $1', [
      person,
    ])
  ).rows[0]!.status;
const audits = async (entity: string, action: string) =>
  (
    await w.h.db.query<{ new: Record<string, unknown>; reason: string | null }>(
      `SELECT new, reason FROM audit_log WHERE entity_id = $1 AND action = $2 ORDER BY created_at`,
      [entity, action],
    )
  ).rows;

describe('a family member receives the house', () => {
  it('names a member of the profile’s family, and the work goes on from its stage', async () => {
    const owner = await w.worker('general');
    const house = await atWork(owner.volunteerId);
    const pm = await w.as(users.pm);
    const before = await read(pm, house.id);
    expect(before).toMatchObject({ mayDecideSuccession: true, successions: [] });
    expect(before.familyMembers).toEqual([
      {
        id: house.member,
        name: 'সালমা খাতুন',
        relationship: expect.objectContaining({ en: 'Spouse' }),
      },
    ]);

    const res = await decide(pm, house.id, {
      outcome: 'family_member',
      familyMemberId: house.member,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'implementation',
      currentStage: 'earth_filling',
      mayDecideSuccession: true,
      successions: [
        {
          status: 'deceased',
          outcome: 'family_member',
          receiver: { name: 'সালমা খাতুন', relationship: { en: 'Spouse' } },
          by: { userId: users.pm },
          reason: REASON,
        },
      ],
    });
    expect(await applicationRow(house.id)).toMatchObject({
      status: 'implementation',
      stage: 'earth_filling',
      outcome: null,
    });
    expect(await profileStatus(house.person)).toBe('deceased');
    expect((await audits(house.person, 'beneficiary.status_changed'))[0]).toMatchObject({
      new: { status: 'deceased' },
      reason: REASON,
    });
    expect((await audits(house.id, 'house.succession_decided'))[0]).toMatchObject({
      new: { outcome: 'family_member', status: 'deceased' },
      reason: REASON,
    });

    // the paid volunteer's phone names them beside the owner
    const snapshot = await w
      .api()
      .get('/api/v1/sync/snapshot')
      .set(bearer(await w.as(house.paid.userId)));
    expect(snapshot.body.data.construction[0].houses).toMatchObject([
      { applicationId: house.id, receiverName: 'সালমা খাতুন' },
    ]);

    // the volunteer who brought it reads who receives the house, never why
    const own = await w.as(owner.userId);
    expect((await read(own, house.id)).successions[0]).toMatchObject({
      receiver: { name: 'সালমা খাতুন' },
      by: null,
      reason: null,
    });
    expect(await read(own, house.id)).toMatchObject({
      mayDecideSuccession: false,
      familyMembers: [],
    });
    const record = await w.api().get(`/api/v1/applications/${house.id}`).set(bearer(own));
    expect(record.body.data.houseReceiver).toMatchObject({
      name: 'সালমা খাতুন',
      relationship: { en: 'Spouse' },
    });
    expect(JSON.stringify(record.body)).not.toContain(REASON);
  });

  it('keeps someone the list does not hold by name and relation, and a later decision stands over it and corrects the profile', async () => {
    const house = await atWork();
    const pm = await w.as(users.pm);
    const first = await decide(pm, house.id, {
      status: 'relocated',
      outcome: 'family_member',
      name: ' আবদুর রহিম ',
      relationshipCode: 'son',
    });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data.successions[0].receiver).toMatchObject({
      name: 'আবদুর রহিম',
      relationship: { en: 'Son' },
    });
    const member = { outcome: 'family_member', familyMemberId: house.member };
    const second = await decide(pm, house.id, { ...member, status: 'relocated' });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(
      second.body.data.successions.map((s: { receiver: { name: string } }) => s.receiver.name),
    ).toEqual(['সালমা খাতুন', 'আবদুর রহিম']);
    // another receiver for the same event leaves the profile as it is
    expect(await profileStatus(house.person)).toBe('relocated');
    expect(await audits(house.person, 'beneficiary.status_changed')).toHaveLength(1);
    // the owner had died after all: the corrected word reaches the profile
    expect((await decide(pm, house.id, member)).status).toBe(200);
    expect(await profileStatus(house.person)).toBe('deceased');
    expect(await audits(house.person, 'beneficiary.status_changed')).toHaveLength(2);
  });

  it('refuses a member of another family, an unknown relation and a decision without its facts', async () => {
    const house = await atWork();
    const other = await atWork();
    const pm = await w.as(users.pm);
    const refused = async (body: object) => {
      const res = await decide(pm, house.id, body);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      return res.body.error.details.map((d: { path: string }) => d.path);
    };
    const member = { outcome: 'family_member' };
    expect(await refused({ ...member, familyMemberId: other.member })).toEqual(['familyMemberId']);
    expect(await refused({ ...member, name: 'রহিম', relationshipCode: 'no_such' })).toEqual([
      'relationshipCode',
    ]);
    expect(await refused({ ...member, name: 'রহিম', relationshipCode: 'self' })).toEqual([
      'relationshipCode',
    ]);
    expect(await refused({ ...member, relationshipCode: 'son' })).toEqual(['name']);
    expect(await refused({ outcome: 'not_built', reason: ' ' })).toEqual(['reason']);
    // a member taken off the list since is no longer anyone's choice
    await w.h.db.query('UPDATE beneficiary_family_members SET active = false WHERE id = $1', [
      house.member,
    ]);
    expect(await refused({ ...member, familyMemberId: house.member })).toEqual(['familyMemberId']);
    expect(await profileStatus(house.person)).toBe('active');
    expect((await read(pm, house.id)).successions).toEqual([]);
  });
});

describe('a house that is not built', () => {
  it('closes with its reason at no cost, and the list counts it apart', async () => {
    const house = await atWork();
    const pm = await w.as(users.pm);
    const summary = async () =>
      (await w.api().get(`/api/v1/projects/${w.project}/houses/summary`).set(bearer(pm))).body.data;
    const before = await summary();
    const res = await decide(pm, house.id, { outcome: 'not_built' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'closed',
      outcome: 'not_built',
      mayRecord: false,
      mayDecideSuccession: false,
      successions: [{ outcome: 'not_built', receiver: null, reason: REASON }],
    });
    expect(await applicationRow(house.id)).toMatchObject({
      status: 'closed',
      outcome: 'not_built',
    });
    expect(await profileStatus(house.person)).toBe('deceased');
    const spent = await w.h.db.query(
      `SELECT 1 FROM budget_ledger WHERE application_id = $1 AND bucket = 'spent'`,
      [house.id],
    );
    expect(spent.rows).toEqual([]);

    const after = await summary();
    expect(after.total).toBe(before.total);
    expect(after.notBuilt).toBe(before.notBuilt + 1);
    const at = (s: typeof after) =>
      s.stages.find((x: { key: string }) => x.key === 'earth_filling').count;
    expect(at(after)).toBe(at(before) - 1);
    const list = async (query: string) =>
      (await w.api().get(`/api/v1/projects/${w.project}/houses?limit=100${query}`).set(bearer(pm)))
        .body.data as { id: string; status: string; outcome: string | null; stuck: boolean }[];
    expect((await list('')).find((h) => h.id === house.id)).toMatchObject({
      status: 'closed',
      outcome: 'not_built',
    });
    expect((await list('&stage=earth_filling')).map((h) => h.id)).not.toContain(house.id);
  });
});

describe('who decides, and when', () => {
  it('is the project’s final approver: not the RPM, and never another program’s PM', async () => {
    const house = await atWork();
    const body = { outcome: 'not_built' };
    const rpm = await w.as(users.rpmDhaka);
    expect(await read(rpm, house.id)).toMatchObject({
      mayDecideSuccession: false,
      familyMembers: [],
    });
    expect((await decide(rpm, house.id, body)).status).toBe(403);
    // the executive holds the approval on another project alone
    expect((await decide(await w.as(users.executive), house.id, body)).status).toBe(404);
    expect((await decide(await w.as(house.paid.userId), house.id, body)).status).toBe(403);

    const stranger = await account(w.h.db, { kind: 'staff', role: 'program_manager' });
    await w.h.db.query('UPDATE programs SET pm_user_id = $1 WHERE id = $2', [
      stranger.id,
      w.world.b1.program,
    ]);
    expect((await decide(await login(w.h, stranger), house.id, body)).status).toBe(404);
    expect(await applicationRow(house.id)).toMatchObject({ status: 'implementation' });
  });

  it('refuses a completed house, an old version and an application that is no house', async () => {
    const house = await atWork();
    const pm = await w.as(users.pm);
    const body = { outcome: 'family_member', familyMemberId: house.member };
    expect((await decide(pm, house.id, body, '"2020-01-01T00:00:00.000Z"')).status).toBe(412);
    await w.h.db.query(
      `UPDATE applications SET status = 'completed', outcome = 'built', completed_at = now() WHERE id = $1`,
      [house.id],
    );
    const done = await decide(pm, house.id, body);
    expect([done.status, done.body.error.code]).toEqual([409, 'house.not_in_work']);
    expect(await profileStatus(house.person)).toBe('active');
    const { id } = await w.house({ status: 'submitted' });
    const none = await decide(pm, id, body, '"x"');
    expect(none.status).toBe(404);
  });
});
