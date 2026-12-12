import { randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { accessWorld } from './support/access-fixtures.js';
import { applicationProject, applicationRow, IDENTITY_ANSWERS } from './support/applications.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import { beneficiary, fakeMobile, fakeNid, volunteer } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The initial and final exams of a self-reliance family: the project's Official দায়ী records
// them, or the family's Local দায়ী once the RPM gives that duty; every result stays, and the
// beneficiary's latest final result in the project decides.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'put' | 'post', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let generalVolunteer: string;
let daeeDhaka: string;
let daeeRangpur: string;

const DAY = 24 * 60 * 60 * 1000;
/** The Dhaka date some days from the test clock's today (negative for the past). */
const day = (offset: number) => isoDateInDhaka(new Date(h.clock.now().getTime() + offset * DAY));

/** An application of the general volunteer for a new person in Dhaka, approved a month ago. */
const application = async (status = 'implementation') => {
  const person = await beneficiary(h.db, world.dhaka, { gender_code: 'male' });
  const approved = new Date(h.clock.now().getTime() - 30 * DAY);
  const id = await applicationRow(h.db, {
    projectId: project,
    versionId,
    loc: world.dhaka,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
    over: {
      submitted_at: approved,
      ...(status === 'implementation' ? { reviewed_at: approved, approved_at: approved } : {}),
    },
  });
  return { id, person };
};

/** A Local দায়ী working on the project in Dhaka. */
const localDaee = async () => {
  const a = await account(h.db, { kind: 'volunteer', role: 'volunteer_local_daee' });
  accounts.set(a.id, a);
  const volunteerId = await volunteer(h.db, world.dhaka, a.id, {
    type: 'local_daee',
    gender_code: 'male',
  });
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution_dawah', '{}', $5, 'accepted')`,
    [randomUUID(), project, volunteerId, world.dhaka.division, world.users.rpmDhaka],
  );
  return a.id;
};

/** Gives the RPM's exam duty to a Local দায়ী on the project. */
const delegate = async (userId: string) => {
  const res = await at(await as(world.users.rpmDhaka), 'post', `/projects/${project}/grants`).send({
    userId,
    permissions: ['exam.record'],
    reason: 'পরীক্ষার দায়িত্ব',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

/** An approved application whose family has its Local দায়ী, so the classes have started. */
const taught = async () => {
  const made = await application();
  const daee = await localDaee();
  const rpm = await as(world.users.rpmDhaka);
  const etag = (await at(rpm, 'get', `/applications/${made.id}`)).headers.etag as string;
  const res = await at(rpm, 'put', `/applications/${made.id}/daee`)
    .set('If-Match', etag)
    .send({ volunteerUserId: daee });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { ...made, daee };
};

const record = (s: Session, id: string, body: Record<string, unknown>) =>
  at(s, 'post', `/applications/${id}/exam-results`).send({ clientUuid: randomUUID(), ...body });
const stageOf = async (id: string) =>
  (await h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [id]))
    .rows[0]!.stage;
const member = async (beneficiaryId: string) => {
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO beneficiary_family_members (id, beneficiary_id, name) VALUES ($1, $2, 'স্ত্রী')`,
    [id, beneficiaryId],
  );
  return id;
};

const staff = (userId: string, projectId: string, roleKey: string, area: string) =>
  h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
     VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
    [randomUUID(), projectId, userId, roleKey, area, world.users.rpmDhaka],
  );

beforeAll(async () => {
  h = await authHarness();
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(h.db, { staff: make('staff'), volunteerUser: make('volunteer') });
  const ctx = new SeedContext(h.container.prisma);
  await seedWorkflows(ctx);
  await seedReferenceLists(ctx);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'EXM',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
  daeeDhaka = await make('staff')('official_daee');
  daeeRangpur = await make('staff')('official_daee');
  await staff(daeeDhaka, project, 'official_daee', world.dhaka.division);
  await staff(daeeRangpur, project, 'official_daee', world.rangpur.division);
});
afterAll(async () => h.close());

describe('the exams of a self-reliance family', () => {
  it('records an initial, a failed final and a passed retake; the latest final decides', async () => {
    const { id, person, daee } = await taught();
    const official = await as(daeeDhaka);

    const initial = await record(official, id, { type: 'initial', heldOn: day(-20), passed: true });
    expect(initial.status, JSON.stringify(initial.body)).toBe(201);
    expect(initial.body.data).toMatchObject({
      type: 'initial',
      passed: true,
      score: null,
      familyMember: null,
      conductedBy: { id: daeeDhaka },
    });
    expect(await stageOf(id)).toBe('initial_exam');

    const failed = await record(official, id, {
      type: 'final',
      heldOn: day(-10),
      score: 38.5,
      passed: false,
    });
    expect(failed.status, JSON.stringify(failed.body)).toBe(201);
    expect(await stageOf(id)).toBe('final_exam');
    const retake = await record(official, id, { type: 'final', heldOn: day(-3), passed: true });
    expect(retake.status, JSON.stringify(retake.body)).toBe(201);

    const read = await at(official, 'get', `/applications/${id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.exams.results.map((r: { type: string }) => r.type)).toEqual([
      'initial',
      'final',
      'final',
    ]);
    expect(read.body.data.exams.latestFinal).toMatchObject({ heldOn: day(-3), passed: true });
    expect(read.body.data.exams.mayRecord).toBe(true);
    const list = await at(official, 'get', `/applications/${id}/exam-results`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(3);

    // the beneficiary's profile shows every result of the project
    const profile = await at(official, 'get', `/beneficiaries/${person}`);
    expect(profile.status, JSON.stringify(profile.body)).toBe(200);
    expect(profile.body.data.exams).toHaveLength(3);
    expect(profile.body.data.exams[0]).toMatchObject({ projectId: project, type: 'initial' });

    // each result is audited; a final tells the দায়ী, the volunteer and the region's RPM
    const audits = await h.db.query(
      `SELECT new FROM audit_log WHERE entity_id = $1 AND action = 'application.exam_recorded'`,
      [id],
    );
    expect(audits.rowCount).toBe(3);
    const told = await h.db.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM notifications
        WHERE template_key = 'exam_results' AND params->>'applicationId' = $1`,
      [id],
    );
    expect(told.rows.map((r) => r.user_id).sort()).toEqual(
      [daee, world.users.general, world.users.rpmDhaka].sort(),
    );
  });

  it('keeps a family member’s result without letting it decide', async () => {
    const { id, person } = await taught();
    const official = await as(daeeDhaka);
    const wife = await member(person);
    expect(
      (await record(official, id, { type: 'initial', heldOn: day(-20), passed: true })).status,
    ).toBe(201);
    expect(
      (await record(official, id, { type: 'final', heldOn: day(-10), passed: false })).status,
    ).toBe(201);
    const hers = await record(official, id, {
      type: 'final',
      heldOn: day(-10),
      passed: true,
      familyMemberId: wife,
    });
    expect(hers.status, JSON.stringify(hers.body)).toBe(201);
    expect(hers.body.data.familyMember).toMatchObject({ id: wife, name: 'স্ত্রী' });
    const read = await at(official, 'get', `/applications/${id}`);
    expect(read.body.data.exams.latestFinal).toMatchObject({ passed: false });
    // the dialog offers the family by name to the one who may record
    expect(read.body.data.exams.members).toEqual([{ id: wife, name: 'স্ত্রী' }]);
    const volunteer = await at(await as(world.users.general), 'get', `/applications/${id}`);
    expect(volunteer.body.data.exams.members).toEqual([]);
  });

  it('names a family member only to a reader of the household', async () => {
    const { id, person, daee } = await taught();
    const wife = await member(person);
    await delegate(daee);
    const official = await as(daeeDhaka);
    expect(
      (await record(official, id, { type: 'initial', heldOn: day(-5), passed: true })).status,
    ).toBe(201);
    // the family's Local দায়ী teaches and records, but does not read the household's names
    const local = await as(daee);
    const sent = await record(local, id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
      familyMemberId: wife,
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(sent.body.data.familyMember).toEqual({ id: wife, name: null });
    const read = await at(local, 'get', `/applications/${id}`);
    expect(read.body.data.exams.members).toEqual([{ id: wife, name: null }]);
    expect(
      read.body.data.exams.results.map((r: { familyMember: unknown }) => r.familyMember),
    ).toEqual([null, { id: wife, name: null }]);
    const listed = await at(local, 'get', `/applications/${id}/exam-results`);
    expect(listed.body.data[1].familyMember).toEqual({ id: wife, name: null });
    // the Official দায়ী reads the household
    const own = await at(official, 'get', `/applications/${id}/exam-results`);
    expect(own.body.data[1].familyMember).toEqual({ id: wife, name: 'স্ত্রী' });
  });

  it('refuses a family member who has left the household (422)', async () => {
    const { id, person } = await taught();
    const gone = await member(person);
    await h.db.query(`UPDATE beneficiary_family_members SET active = false WHERE id = $1`, [gone]);
    const res = await record(await as(daeeDhaka), id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
      familyMemberId: gone,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.error.code).toBe('exam.not_family_member');
  });

  it('refuses another beneficiary’s family member (422)', async () => {
    const { id } = await taught();
    const other = await beneficiary(h.db, world.dhaka, { gender_code: 'female' });
    const res = await record(await as(daeeDhaka), id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
      familyMemberId: await member(other),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.error.code).toBe('exam.not_family_member');
  });

  it('lets the family’s Local দায়ী record only once the RPM gives the duty', async () => {
    const { id, daee } = await taught();
    const local = await as(daee);
    const before = await record(local, id, { type: 'initial', heldOn: day(-5), passed: true });
    expect(before.status, JSON.stringify(before.body)).toBe(403);
    await delegate(daee);
    const after = await record(await as(daee), id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
    });
    expect(after.status, JSON.stringify(after.body)).toBe(201);
    expect(after.body.data.conductedBy).toMatchObject({ id: daee });
  });

  it('lets the family’s Local দায়ী go once their work on the project ends', async () => {
    const { id, daee } = await taught();
    await delegate(daee);
    expect((await at(await as(daee), 'get', `/applications/${id}`)).status).toBe(200);
    await h.db.query(
      `UPDATE project_volunteers SET ended_at = now()
        WHERE project_id = $1 AND volunteer_id = (SELECT id FROM volunteers WHERE user_id = $2)`,
      [project, daee],
    );
    const local = await as(daee);
    expect([403, 404]).toContain((await at(local, 'get', `/applications/${id}`)).status);
    const res = await record(local, id, { type: 'initial', heldOn: day(-5), passed: true });
    expect([403, 404]).toContain(res.status);
  });

  it('never lets a দায়ী with the duty record for a family they do not teach (404)', async () => {
    const { id } = await taught();
    const stranger = await localDaee();
    await delegate(stranger);
    const res = await record(await as(stranger), id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(404);
  });

  it('refuses the volunteer, the RPM and the Monitoring Team (403) and another region (404)', async () => {
    const { id } = await taught();
    for (const who of [world.users.general, world.users.rpmDhaka, world.users.monitoring]) {
      const res = await record(await as(who), id, {
        type: 'initial',
        heldOn: day(-5),
        passed: true,
      });
      expect(res.status, `${who} ${JSON.stringify(res.body)}`).toBe(403);
    }
    const far = await record(await as(daeeRangpur), id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
    });
    expect(far.status).toBe(404);
    expect(await stageOf(id)).toBe('training');
  });

  it('refuses an application not yet approved (409), and one whose classes have not started', async () => {
    const reviewed = await application('reviewed');
    const official = await as(daeeDhaka);
    const early = await record(official, reviewed.id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
    });
    expect(early.status, JSON.stringify(early.body)).toBe(409);
    expect(early.body.error.code).toBe('exam.application_not_approved');

    const untaught = await application();
    const noDaee = await record(official, untaught.id, {
      type: 'initial',
      heldOn: day(-5),
      passed: true,
    });
    expect(noDaee.status).toBe(409);
    expect(noDaee.body.error.code).toBe('exam.out_of_order');

    const { id } = await taught();
    const finalFirst = await record(official, id, { type: 'final', heldOn: day(-5), passed: true });
    expect(finalFirst.status).toBe(409);
    expect(finalFirst.body.error.code).toBe('exam.out_of_order');
  });

  it('refuses a date in the future or before the approval (422)', async () => {
    const { id } = await taught();
    const official = await as(daeeDhaka);
    for (const heldOn of [day(1), day(-31)]) {
      const res = await record(official, id, { type: 'initial', heldOn, passed: true });
      expect(res.status, heldOn).toBe(422);
      expect(res.body.error.code).toBe('exam.date_out_of_range');
    }
    expect(await stageOf(id)).toBe('training');
  });

  it('refuses a second result of the person in one sitting (409), and answers a replay', async () => {
    const { id } = await taught();
    const official = await as(daeeDhaka);
    const clientUuid = randomUUID();
    const body = { type: 'initial', heldOn: day(-5), passed: true, clientUuid };
    const first = await at(official, 'post', `/applications/${id}/exam-results`).send(body);
    expect(first.status).toBe(201);
    const replay = await at(official, 'post', `/applications/${id}/exam-results`).send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(first.body.data.id);
    const second = await record(official, id, { type: 'initial', heldOn: day(-5), passed: false });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('exam.result_exists');
    // one sitting of this দায়ী that day, which the other cases' results of the day share
    const rows = await h.db.query(
      `SELECT 1 FROM exams
        WHERE project_id = $1 AND type = 'initial' AND held_on = $2 AND conducted_by = $3`,
      [project, day(-5), daeeDhaka],
    );
    expect(rows.rowCount).toBe(1);
  });

  it('answers the same result to a resend that arrives while the first is saving', async () => {
    const { id } = await taught();
    const official = await as(daeeDhaka);
    const body = { type: 'initial', heldOn: day(-6), passed: true, clientUuid: randomUUID() };
    const send = () => at(official, 'post', `/applications/${id}/exam-results`).send(body);
    const both = await Promise.all([send(), send()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(both[0]!.body.data.id).toBe(both[1]!.body.data.id);
  });

  it('refuses a client id that belongs to another application’s result (422)', async () => {
    const one = await taught();
    const two = await taught();
    const official = await as(daeeDhaka);
    const clientUuid = randomUUID();
    const body = { type: 'initial', heldOn: day(-7), passed: true, clientUuid };
    expect(
      (await at(official, 'post', `/applications/${one.id}/exam-results`).send(body)).status,
    ).toBe(201);
    const res = await at(official, 'post', `/applications/${two.id}/exam-results`).send(body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation.failed');
  });

  it('never counts a pass in another project here', async () => {
    const { id, person } = await taught();
    const official = await as(daeeDhaka);
    expect(
      (await record(official, id, { type: 'initial', heldOn: day(-20), passed: true })).status,
    ).toBe(201);
    expect(
      (await record(official, id, { type: 'final', heldOn: day(-10), passed: false })).status,
    ).toBe(201);
    const sitting = randomUUID();
    await h.db.query(
      `INSERT INTO exams (id, project_id, type, held_on, conducted_by) VALUES ($1, $2, 'final', $3, $4)`,
      [sitting, world.a2.id, day(-1), daeeDhaka],
    );
    await h.db.query(
      `INSERT INTO exam_results (id, exam_id, beneficiary_id, passed) VALUES ($1, $2, $3, true)`,
      [randomUUID(), sitting, person],
    );
    const read = await at(official, 'get', `/applications/${id}`);
    expect(read.body.data.exams.latestFinal).toMatchObject({ heldOn: day(-10), passed: false });
    expect(read.body.data.exams.results).toHaveLength(2);
  });
});
