import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { isoDateInDhaka } from '@css/shared/format';
import { jpeg } from '../support/images.js';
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
import { beneficiary, fakeMobile, fakeNid } from './support/fixtures.js';
import { draftProject } from './support/projects.js';

// The follow-ups of a beneficiary: an official of the area writes a comment whenever they check on
// the person, also after the project closed; the server sets the day and the project. The office
// reads them on the profile, newest first, the ones of the earlier form with their answers; a
// volunteer neither records nor reads them, and a resent follow-up is the same one.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'post' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let generalVolunteer: string;
/** A running project of another program, which the executive does not reach. */
let elsewhere: { projectId: string; versionId: string };

/** An application of this person in Dhaka, in the given state. */
const applied = async (
  person: string,
  status: string,
  on: { projectId: string; versionId: string } = { projectId: project, versionId },
) => {
  await applicationRow(h.db, {
    ...on,
    loc: world.dhaka,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    // the other project's own form need not hold these questions
    ...(on.projectId === project
      ? { answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka) }
      : {}),
    over: { submitted_at: new Date() },
  });
};
/** A person with an application of the project in Dhaka, in the given state. */
const applicant = async (status = 'approved') => {
  const person = await beneficiary(h.db, world.dhaka, {});
  await applied(person, status);
  return person;
};
const followUp = (s: Session, person: string, body: Record<string, unknown> = {}) =>
  at(s, 'post', `/beneficiaries/${person}/follow-ups`).send({
    clientUuid: randomUUID(),
    remarks: 'দোকান ভালো চলছে',
    ...body,
  });
const list = (s: Session, person: string, query = '') =>
  at(s, 'get', `/beneficiaries/${person}/follow-ups${query}`);

let fill = 0;
/** A small JPEG whose bytes no other upload of the run shares. */
const photo = () => {
  fill += 1;
  const head = jpeg({ metadata: false });
  const bytes = Buffer.concat([head, Buffer.alloc(2000, fill % 250)]);
  bytes.writeUInt32BE(fill, head.length);
  return bytes;
};
/** Uploads one photo to a follow-up; answers the finalize's response. */
async function uploadPhoto(s: Session, followUpId: string, slot = 'followup_photo') {
  const bytes = photo();
  const created = await api()
    .post('/api/v1/upload-sessions')
    .set(bearer(s))
    .send({
      clientUuid: randomUUID(),
      kind: 'followup_photo',
      entityType: 'followup_evaluation',
      entityId: followUpId,
      slot,
      mime: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'camera',
    });
  if (created.status !== 201) return created;
  const id = created.body.data.id as string;
  const part = await api()
    .put(`/api/v1/upload-sessions/${id}/parts/1`)
    .set(bearer(s))
    .set('Content-Type', 'application/octet-stream')
    .send(bytes);
  expect(part.status).toBe(200);
  return api().post(`/api/v1/upload-sessions/${id}/finalize`).set(bearer(s));
}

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
    code: 'FUP',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  elsewhere = {
    projectId: world.b1.id,
    versionId: (
      await h.db.query<{ id: string }>(
        `SELECT v.id FROM form_versions v JOIN forms f ON f.id = v.form_id WHERE f.project_id = $1 LIMIT 1`,
        [world.b1.id],
      )
    ).rows[0]!.id,
  };
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.dhaka.division, world.users.rpmDhaka],
  );
  // the executive and the Rangpur RPM are officials of the project, each in their own region
  for (const [userId, role, area] of [
    [world.users.executive, 'project_executive', world.dhaka.division],
    [world.users.rpmRangpur, 'regional_program_manager', world.rangpur.division],
  ] as const)
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
       VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
      [randomUUID(), project, userId, role, area, world.users.rpmDhaka],
    );
  // the general volunteer works on the project, and so holds the visit permission by assignment
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('the follow-up evaluations of a beneficiary', () => {
  it('are a comment of an official of the area, of today and of the project, read newest first', async () => {
    const executive = await as(world.users.executive);
    const person = await applicant();
    const first = await followUp(executive, person);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.data).toMatchObject({
      beneficiaryId: person,
      project: { id: project },
      method: null,
      evaluatedOn: isoDateInDhaka(h.clock.now()),
      evaluatedBy: { id: world.users.executive },
      answers: {},
      remarks: 'দোকান ভালো চলছে',
      photos: [],
    });
    const second = await followUp(executive, person, { remarks: 'ফোনে পাওয়া যায়নি' });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const read = await list(executive, person);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.data.map((f: { id: string }) => f.id)).toEqual([
      second.body.data.id,
      first.body.data.id,
    ]);
    expect(read.body.meta.total).toBe(2);
    const paged = await list(executive, person, '?limit=1&page=2');
    expect(paged.body.data.map((f: { id: string }) => f.id)).toEqual([first.body.data.id]);
    // the profile counts them
    const profile = await at(executive, 'get', `/beneficiaries/${person}`);
    expect(profile.body.data.followUps.evaluations).toHaveLength(2);
    const audits = await h.db.query(
      `SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'beneficiary.follow_up_recorded'`,
      [person],
    );
    expect(audits.rowCount).toBe(2);
  });

  it('belong to the project that approved the person, then to the latest, never to one out of reach', async () => {
    const executive = await as(world.users.executive);
    const head = await as(world.users.head);
    const person = await applicant('rejected');
    // a later application on another program's project, which the executive does not reach
    await applied(person, 'submitted', elsewhere);
    expect((await followUp(executive, person)).body.data.project).toMatchObject({ id: project });
    // the one who reaches both gets the latest, until one of them holds its approval
    expect((await followUp(head, person)).body.data.project).toMatchObject({
      id: elsewhere.projectId,
    });
    await h.db.query(
      `UPDATE applications SET status = 'completed' WHERE beneficiary_id = $1 AND project_id = $2`,
      [person, project],
    );
    expect((await followUp(head, person)).body.data.project).toMatchObject({ id: project });
  });

  it('keep the answers and the method of an earlier follow-up readable', async () => {
    const executive = await as(world.users.executive);
    const person = await applicant();
    await h.db.query(
      `INSERT INTO followup_evaluations (id, beneficiary_id, project_id, evaluated_by, evaluated_at, method, answers, created_by, updated_by)
       VALUES ($1, $2, $3, $4, '2026-12-01', 'visit', $5, $4, $4)`,
      [
        randomUUID(),
        person,
        project,
        world.users.executive,
        JSON.stringify({
          business_started: true,
          current_income: 6000,
          main_problem: 'বাজার দূরে',
        }),
      ],
    );
    const read = await list(executive, person);
    expect(read.body.data[0]).toMatchObject({
      method: 'visit',
      evaluatedOn: '2026-12-01',
      answers: { business_started: true, current_income: 6000, main_problem: 'বাজার দূরে' },
      remarks: null,
    });
  });

  it.each(['closed', 'cancelled'])(
    'are recorded on a %s project too, with their photos',
    async (status) => {
      const person = await applicant('completed');
      const executive = await as(world.users.executive);
      await h.db.query(`UPDATE projects SET status = $2 WHERE id = $1`, [project, status]);
      try {
        const res = await followUp(executive, person);
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const sent = await uploadPhoto(executive, res.body.data.id as string);
        expect(sent.status, JSON.stringify(sent.body)).toBe(201);
        const read = await list(executive, person);
        expect(read.body.data[0].photos).toEqual([sent.body.data.id]);
      } finally {
        await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [project]);
      }
    },
  );

  it('answers a resent follow-up with the same one', async () => {
    const executive = await as(world.users.executive);
    const person = await applicant();
    const body = { clientUuid: randomUUID() };
    const first = await followUp(executive, person, body);
    expect(first.status).toBe(201);
    const again = await followUp(executive, person, body);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    // the same client id for another person is refused
    const other = await followUp(executive, await applicant(), body);
    expect(other.status).toBe(422);
    const count = await h.db.query('SELECT 1 FROM followup_evaluations WHERE beneficiary_id = $1', [
      person,
    ]);
    expect(count.rowCount).toBe(1);
  });

  it('refuses an empty comment and anything the server sets itself', async () => {
    const executive = await as(world.users.executive);
    const person = await applicant();
    for (const body of [
      { remarks: undefined },
      { remarks: '   ' },
      { evaluatedOn: '2026-12-10' },
      { projectId: project },
      { answers: {} },
    ])
      expect((await followUp(executive, person, body)).status, JSON.stringify(body)).toBe(422);
    const none = await h.db.query('SELECT 1 FROM followup_evaluations WHERE beneficiary_id = $1', [
      person,
    ]);
    expect(none.rowCount).toBe(0);
  });

  it('are an official’s of the area alone, and only the office reads them', async () => {
    const person = await applicant();
    // the Rangpur RPM holds the permission, but not over a Dhaka person
    const rangpur = await followUp(await as(world.users.rpmRangpur), person);
    expect(rangpur.status).toBe(404);
    expect((await list(await as(world.users.rpmRangpur), person)).status).toBe(404);
    // a volunteer holds no follow-up permission
    const volunteer = await as(world.users.general);
    expect((await followUp(volunteer, person)).status).toBe(403);
    expect((await list(volunteer, person)).status).toBe(403);
    expect((await followUp(await as(world.users.executive), person)).status).toBe(201);
    // the Department Head reads them
    const head = await as(world.users.head);
    const read = await list(head, person);
    expect(read.status).toBe(200);
    expect(read.body.data).toHaveLength(1);
    // a merged profile takes no follow-up
    const kept = await applicant();
    await h.db.query('UPDATE beneficiaries SET merged_into_id = $1 WHERE id = $2', [kept, person]);
    expect((await followUp(await as(world.users.executive), person)).status).toBe(404);
  });

  it('takes photos from the official who checked, which the office reads and a volunteer never does', async () => {
    const executive = await as(world.users.executive);
    const person = await applicant();
    const made = await followUp(executive, person);
    expect(made.status).toBe(201);
    const followUpId = made.body.data.id as string;
    // the volunteer may upload to the project, but no follow-up photo
    const volunteer = await as(world.users.general);
    expect((await uploadPhoto(volunteer, followUpId)).status).toBe(403);
    // the Dhaka RPM may record follow-ups here, but adds no photo to another official's
    expect((await uploadPhoto(await as(world.users.rpmDhaka), followUpId)).status).toBe(403);
    // a follow-up photo goes under its own slot, where the list reads it
    expect((await uploadPhoto(executive, followUpId, 'evidence')).status).toBe(422);
    const done = await uploadPhoto(executive, followUpId);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const fileId = done.body.data.id as string;
    const read = await list(executive, person);
    expect(read.body.data[0].photos).toEqual([fileId]);
    // the scan clears it, as the photo job does
    await h.db.query(`UPDATE files SET virus_scan = 'clean' WHERE id = $1`, [fileId]);
    expect((await at(executive, 'get', `/files/${fileId}/content`)).status).toBe(200);
    expect((await at(volunteer, 'get', `/files/${fileId}/content`)).status).toBe(404);
    const head = await at(await as(world.users.head), 'get', `/files/${fileId}/content`);
    expect(head.status).toBe(200);
    // a follow-up of no project takes no photo
    const loose = await followUp(
      await as(world.users.head),
      await beneficiary(h.db, world.dhaka, {}),
    );
    expect(loose.status, JSON.stringify(loose.body)).toBe(201);
    expect(loose.body.data.project).toBeNull();
    expect(
      (await uploadPhoto(await as(world.users.head), loose.body.data.id as string)).status,
    ).toBe(404);
  });
});
