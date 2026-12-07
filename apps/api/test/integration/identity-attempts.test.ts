import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AuthHarness, authHarness, bearer, type Session } from './support/auth-app.js';
import * as f from './support/fixtures.js';
import { syncWorld } from './support/sync.js';

// What stays on record when a volunteer tries an application for a person who already has one in
// the session, or an entry taken offline waits because its number is known under another name:
// one row per entry with the profile concerned, and nothing for a replay or for an official.
let h: AuthHarness;
let w: Awaited<ReturnType<typeof syncWorld>>;
let teamVolunteer: string;
const DAY = 24 * 3_600_000;

beforeAll(async () => {
  h = await authHarness();
  w = await syncWorld(h);
  // a team member under the Dhaka volunteer
  teamVolunteer = await f.volunteer(h.db, w.world.dhaka, w.world.users.team, {
    type: 'team_member',
  });
  await h.db.query(
    `INSERT INTO volunteer_teams (id, project_id, lead_volunteer_id, member_volunteer_id, consent_status, consent_at, created_by)
     VALUES ($1, $2, $3, $4, 'accepted', now(), $5)`,
    [randomUUID(), w.project, w.generalVolunteer, teamVolunteer, w.world.users.general],
  );
});
afterAll(async () => h.close());

interface Attempt {
  project_id: string;
  volunteer_id: string;
  actor_user_id: string;
  beneficiary_id: string;
  kind: string;
  client_uuid: string | null;
}
/** The attempts kept about one profile, oldest first. */
const attemptsOn = async (beneficiaryId: string) =>
  (
    await h.db.query<Attempt>(
      `SELECT project_id, volunteer_id, actor_user_id, beneficiary_id, kind, client_uuid
         FROM identity_attempts WHERE beneficiary_id = $1 ORDER BY created_at, id`,
      [beneficiaryId],
    )
  ).rows;
const attemptCount = async () =>
  Number((await h.db.query('SELECT count(*) AS n FROM identity_attempts')).rows[0].n);

/** A profile with a number of its own, and that number. */
const person = async (over: Record<string, unknown> = {}) => {
  const nid = f.fakeNid();
  return { nid, id: (await f.beneficiary(h.db, w.world.dhaka, { nid, ...over })) as string };
};
const body = (answers: unknown[], clientUuid = randomUUID()) => ({
  clientUuid,
  projectId: w.project,
  formVersionId: w.versionId,
  answers,
});
const create = (s: Session, sent: ReturnType<typeof body>) =>
  w.api().post(`/api/v1/projects/${w.project}/applications`).set(bearer(s)).send(sent);
/** A draft of the person in the session, so the next one for them is a second one. */
const applied = async (s: Session, nid: string) => {
  const made = await create(s, body(w.identity(nid)));
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.data.id as string;
};
const expectAlreadyApplied = (res: { status: number; body: { error?: { code?: string } } }) => {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  expect(res.body.error?.code).toBe('beneficiary.already_applied');
};

describe('a refused application for a person who already has one', () => {
  it('keeps one attempt with the profile, the volunteer and the entry, and no identity number', async () => {
    const s = await w.as(w.world.users.general);
    const known = await person();
    await applied(s, known.nid);
    const second = body(w.identity(known.nid));
    expectAlreadyApplied(await create(s, second));
    const rows = await attemptsOn(known.id);
    expect(rows).toEqual([
      {
        project_id: w.project,
        volunteer_id: w.generalVolunteer,
        actor_user_id: w.world.users.general,
        beneficiary_id: known.id,
        kind: 'refused',
        client_uuid: second.clientUuid,
      },
    ]);
    // the row names the profile and never the number
    const whole = await h.db.query('SELECT * FROM identity_attempts WHERE beneficiary_id = $1', [
      known.id,
    ]);
    expect(JSON.stringify(whole.rows)).not.toContain(known.nid);
    // the same entry sent again is the same attempt
    expectAlreadyApplied(await create(s, second));
    expect(await attemptsOn(known.id)).toHaveLength(1);
    // another entry for the person is another attempt
    expectAlreadyApplied(await create(s, body(w.identity(known.nid))));
    expect(await attemptsOn(known.id)).toHaveLength(2);
  });

  it('keeps nothing for a replay of the entry that was taken', async () => {
    const s = await w.as(w.world.users.general);
    const known = await person();
    const first = body(w.identity(known.nid));
    expect((await create(s, first)).status).toBe(201);
    const before = await attemptCount();
    const again = await create(s, first);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(await attemptCount()).toBe(before);
  });

  it('keeps nothing for an official who is refused', async () => {
    const known = await person();
    await applied(await w.as(w.world.users.general), known.nid);
    const rpm = await w.as(w.world.users.rpmDhaka);
    expectAlreadyApplied(await create(rpm, body(w.identity(known.nid))));
    expect(await attemptsOn(known.id)).toEqual([]);
  });

  it('counts a team member’s attempt on the lead, with the member as the one who tried', async () => {
    const known = await person();
    await applied(await w.as(w.world.users.general), known.nid);
    const member = await w.as(w.world.users.team);
    expectAlreadyApplied(await create(member, body(w.identity(known.nid))));
    expect(await attemptsOn(known.id)).toMatchObject([
      { volunteer_id: w.generalVolunteer, actor_user_id: w.world.users.team, kind: 'refused' },
    ]);
  });

  it('keeps one attempt for a draft whose number is changed to a person who already applied', async () => {
    const s = await w.as(w.world.users.general);
    const known = await person();
    await applied(s, known.nid);
    const draft = body(w.identity());
    const made = await create(s, draft);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.data.id as string;
    const save = async () =>
      w
        .at(s, 'patch', `/applications/${id}`)
        .set('If-Match', (await w.at(s, 'get', `/applications/${id}`)).headers.etag as string)
        .send({ answers: w.identity(known.nid) });
    expectAlreadyApplied(await save());
    expect(await attemptsOn(known.id)).toMatchObject([
      { volunteer_id: w.generalVolunteer, kind: 'refused', client_uuid: draft.clientUuid },
    ]);
    // the same draft saved again is the same attempt
    expectAlreadyApplied(await save());
    expect(await attemptsOn(known.id)).toHaveLength(1);
  });

  it('keeps an attempt for a draft sent after its profile was merged into one that applied', async () => {
    const s = await w.as(w.world.users.general);
    const kept = await person();
    const first = await applied(s, kept.nid);
    // the office decided the first one, so the merge does not wait for it
    await h.db.query(`UPDATE applications SET status = 'rejected' WHERE id = $1`, [first]);
    const retired = await person();
    const draft = body(w.identity(retired.nid));
    const made = await create(s, draft);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const merge = await w
      .at(await w.as(w.world.users.head), 'post', '/beneficiary-merges/direct')
      .send({ keptId: kept.id, mergedId: retired.id, reason: 'একই মানুষ, দুইবার নিবন্ধন হয়েছিল' });
    expect(merge.status, JSON.stringify(merge.body)).toBe(201);
    const before = await attemptCount();
    expectAlreadyApplied(await w.act(s, made.body.data.id as string, 'submit'));
    expect(await attemptCount()).toBe(before + 1);
    const { rows } = await h.db.query<Attempt>(
      `SELECT project_id, volunteer_id, actor_user_id, beneficiary_id, kind, client_uuid
         FROM identity_attempts WHERE client_uuid = $1`,
      [draft.clientUuid],
    );
    expect(rows).toMatchObject([{ volunteer_id: w.generalVolunteer, kind: 'refused' }]);
    expect([kept.id, retired.id]).toContain(rows[0]!.beneficiary_id);
  });
});

describe('an entry taken offline and held for the office', () => {
  it('keeps one attempt of the kind held when the number is known under another name', async () => {
    const s = await w.as(w.world.users.general);
    const known = await person({ name: 'আব্দুল করিম' });
    const entry = w.draft(
      w.identity(known.nid, f.fakeMobile(), { q_name: { t: 'short_text', v: 'আব্দুল রহিম' } }),
    );
    const res = await w.batch(s, [entry]).expect(200);
    expect(w.resultOf(res, entry.clientUuid)).toMatchObject({
      result: 'needs_verification',
      code: 'existing_identity',
    });
    const one = [
      {
        project_id: w.project,
        volunteer_id: w.generalVolunteer,
        actor_user_id: w.world.users.general,
        beneficiary_id: known.id,
        kind: 'held',
        client_uuid: entry.clientUuid,
      },
    ];
    expect(await attemptsOn(known.id)).toEqual(one);
    // the phone sends the record again: the entry is there already
    await w.batch(s, [entry]).expect(200);
    expect(await attemptsOn(known.id)).toEqual(one);
  });

  it('keeps nothing for an entry held only because it came late', async () => {
    const s = await w.as(w.world.users.general);
    const dhakaDay = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d);
    await h.db.query('UPDATE projects SET apply_to = $2 WHERE id = $1', [
      w.project,
      dhakaDay(new Date(h.clock.now().getTime() - DAY)),
    ]);
    try {
      const before = await attemptCount();
      const late = w.draft(w.identity(), {
        clientCreatedAt: new Date(h.clock.now().getTime() - 2 * DAY).toISOString(),
      });
      const res = await w.batch(s, [late]).expect(200);
      expect(w.resultOf(res, late.clientUuid)).toMatchObject({
        result: 'needs_verification',
        code: 'late_sync',
      });
      expect(await attemptCount()).toBe(before);
    } finally {
      await h.db.query(`UPDATE projects SET apply_to = '2099-12-31' WHERE id = $1`, [w.project]);
    }
  });
});
