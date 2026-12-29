import { randomUUID } from 'node:crypto';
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

// The Local দায়ী of an approved self-reliance application: the RPM gives the family a দায়ী of
// the project, a female beneficiary only a female দায়ী, the first one starts the dawah classes,
// a later one takes the place of the earlier, and the দায়ী then reads the application as a
// volunteer does, without the office's part.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const at = (s: Session, method: 'get' | 'put', path: string) =>
  api()[method](`/api/v1${path}`).set(bearer(s));

let project: string;
let versionId: string;
let otherProject: string;
let generalVolunteer: string;
type Loc = typeof world.dhaka;

/** An application of the general volunteer for a new person in Dhaka, in the given state. */
const application = async (
  gender: 'female' | 'male',
  status = 'implementation',
  on?: { projectId: string; versionId: string },
) => {
  const person = await beneficiary(h.db, world.dhaka, { gender_code: gender });
  return applicationRow(h.db, {
    projectId: on?.projectId ?? project,
    versionId: on?.versionId ?? versionId,
    loc: world.dhaka,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
    over: {
      submitted_at: new Date(),
      ...(status === 'implementation' ? { reviewed_at: new Date(), approved_at: new Date() } : {}),
    },
  });
};

/** A দায়ী volunteer with the gender, working on the project in the region. */
const daee = async (
  gender: 'female' | 'male' | null,
  opts: {
    type?: 'local_daee' | 'both' | 'general';
    projectId?: string;
    loc?: Loc;
    /** The area the assignment holds, the division of `loc` by default. */
    region?: string;
  } = {},
) => {
  const type = opts.type ?? 'local_daee';
  const a = await account(h.db, { kind: 'volunteer', role: `volunteer_${type}` });
  accounts.set(a.id, a);
  const loc = opts.loc ?? world.dhaka;
  const volunteerId = await volunteer(h.db, loc, a.id, { type, gender_code: gender });
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, $5, '{}', $6, 'accepted')`,
    [
      randomUUID(),
      opts.projectId ?? project,
      volunteerId,
      opts.region ?? loc.division,
      type === 'general' ? 'application_distribution' : 'application_distribution_dawah',
      world.users.rpmDhaka,
    ],
  );
  return a.id;
};

const etagOf = async (s: Session, id: string) =>
  (await at(s, 'get', `/applications/${id}`)).headers.etag as string | undefined;
const assign = async (s: Session, id: string, volunteerUserId: string) =>
  at(s, 'put', `/applications/${id}/daee`)
    .set('If-Match', (await etagOf(s, id)) ?? '"none"')
    .send({ volunteerUserId });
const rowsOf = async (id: string) =>
  (
    await h.db.query<{ assignee_user_id: string; active_to: Date | null; kind: string }>(
      `SELECT assignee_user_id, active_to, kind FROM work_assignments
        WHERE target_type = 'application' AND target_id = $1 ORDER BY created_at, id`,
      [id],
    )
  ).rows;
const stageOf = async (id: string) =>
  (await h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [id]))
    .rows[0]!.stage;
const auditsOf = async (id: string) =>
  (
    await h.db.query<{ new: Record<string, unknown> }>(
      `SELECT new FROM audit_log
        WHERE entity_type = 'application' AND entity_id = $1 AND action = 'application.daee_assigned'
        ORDER BY created_at, id`,
      [id],
    )
  ).rows.map((r) => r.new);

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
    code: 'SRD',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  otherProject = world.a2.id;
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
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), project, world.rangpur.division, world.users.rpmRangpur],
  );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('the দায়ী of an application', () => {
  it('gives a female beneficiary a female দায়ী, starts the classes, and a change ends the earlier', async () => {
    const id = await application('female');
    const first = await daee('female');
    const second = await daee('female', { type: 'both' });
    const rpm = await as(world.users.rpmDhaka);

    const res = await assign(rpm, id, first);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.daee).toMatchObject({ userId: first });
    expect(await stageOf(id)).toBe('training');

    const changed = await assign(rpm, id, second);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.data.daee).toMatchObject({ userId: second });
    expect(await stageOf(id)).toBe('training');
    const rows = await rowsOf(id);
    expect(rows.map((r) => [r.assignee_user_id, r.active_to === null, r.kind])).toEqual([
      [first, false, 'local_daee'],
      [second, true, 'local_daee'],
    ]);
    const audits = await auditsOf(id);
    expect(audits).toHaveLength(2);
    expect(audits[1]).toMatchObject({ daeeUserId: second, previousUserId: first });
  });

  it('answers the same দায়ী again with 200 and an audit entry marked unchanged', async () => {
    const id = await application('female');
    const one = await daee('female');
    const rpm = await as(world.users.rpmDhaka);
    expect((await assign(rpm, id, one)).status).toBe(200);
    const again = await assign(rpm, id, one);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect((await rowsOf(id)).filter((r) => r.active_to === null)).toHaveLength(1);
    expect((await auditsOf(id))[1]).toMatchObject({ daeeUserId: one, unchanged: true });
  });

  it('refuses a male দায়ী, or one with no gender yet, for a female beneficiary (422)', async () => {
    const id = await application('female');
    const rpm = await as(world.users.rpmDhaka);
    for (const gender of ['male', null] as const) {
      const res = await assign(rpm, id, await daee(gender));
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.code).toBe('daee.gender_mismatch');
    }
    expect(await rowsOf(id)).toHaveLength(0);
    expect(await stageOf(id)).toBeNull();
  });

  it('gives a male beneficiary a দায়ী of either gender', async () => {
    const rpm = await as(world.users.rpmDhaka);
    for (const gender of ['male', 'female'] as const) {
      const id = await application('male');
      const res = await assign(rpm, id, await daee(gender));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
  });

  it('refuses a person who is not a দায়ী of the project (422)', async () => {
    const id = await application('male');
    const rpm = await as(world.users.rpmDhaka);
    const general = await daee('male', { type: 'general' });
    const elsewhere = await daee('male', { projectId: otherProject });
    const otherRegion = await daee('male', { loc: world.rangpur });
    for (const who of [general, elsewhere, otherRegion, world.users.executive]) {
      const res = await assign(rpm, id, who);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.code).toBe('daee.not_project_daee');
    }
  });

  it('refuses an application that is not approved (409)', async () => {
    const id = await application('male', 'reviewed');
    const res = await assign(await as(world.users.rpmDhaka), id, await daee('male'));
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error.code).toBe('daee.application_not_approved');
  });

  it('hides the application from an RPM of another region (404) and refuses a volunteer (403)', async () => {
    const id = await application('male');
    const one = await daee('male');
    const rangpur = await as(world.users.rpmRangpur);
    const hidden = await at(rangpur, 'put', `/applications/${id}/daee`)
      .set('If-Match', '"x"')
      .send({ volunteerUserId: one });
    expect(hidden.status).toBe(404);
    const volunteer = await as(world.users.general);
    const refused = await at(volunteer, 'put', `/applications/${id}/daee`)
      .set('If-Match', '"x"')
      .send({ volunteerUserId: one });
    expect(refused.status).toBe(403);
    expect(await rowsOf(id)).toHaveLength(0);
  });

  it('lets the দায়ী read the application without the office part, and tells the দায়ী and the volunteer', async () => {
    const id = await application('female');
    const one = await daee('female');
    const reader = await as(one);
    expect((await at(reader, 'get', `/applications/${id}`)).status).toBe(404);
    expect((await assign(await as(world.users.rpmDhaka), id, one)).status).toBe(200);

    const read = await at(reader, 'get', `/applications/${id}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.data.zakat ?? null).toBeNull();
    expect(read.body.data.decisionComment ?? null).toBeNull();
    expect(read.body.data.visits ?? null).toBeNull();
    expect(read.body.data.daee).toMatchObject({ userId: one });

    const notices = await h.db.query<{ user_id: string }>(
      `SELECT user_id FROM notifications WHERE template_key = 'classes_started' AND params->>'applicationId' = $1`,
      [id],
    );
    expect(notices.rows.map((r) => r.user_id).sort()).toEqual([one, world.users.general].sort());
  });

  it('reads a both-type দায়ী the application it was given', async () => {
    const id = await application('male');
    const both = await daee('male', { type: 'both' });
    expect((await assign(await as(world.users.rpmDhaka), id, both)).status).toBe(200);
    const read = await at(await as(both), 'get', `/applications/${id}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
  });

  it('lists the project’s দায়ীs of the region with their gender, and who a female beneficiary may take', async () => {
    const id = await application('female');
    const woman = await daee('female');
    const man = await daee('male');
    const unknown = await daee(null);
    const rangpurDaee = await daee('female', { loc: world.rangpur });
    const rpm = await as(world.users.rpmDhaka);
    expect((await assign(rpm, id, woman)).status).toBe(200);
    const res = await at(rpm, 'get', `/projects/${project}/daee-candidates?applicationId=${id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = res.body.data as {
      userId: string;
      gender: string | null;
      allowed: boolean;
      current: boolean;
      activeCount: number;
    }[];
    const of = (userId: string) => rows.find((r) => r.userId === userId);
    expect(of(woman)).toMatchObject({ gender: 'female', allowed: true, current: true });
    expect(of(woman)!.activeCount).toBeGreaterThanOrEqual(1);
    expect(of(man)).toMatchObject({ gender: 'male', allowed: false, current: false });
    expect(of(unknown)).toMatchObject({ gender: null, allowed: false });
    expect(of(rangpurDaee)).toBeUndefined();
    expect(of(world.users.general)).toBeUndefined();

    const elsewhere = await at(
      await as(world.users.rpmRangpur),
      'get',
      `/projects/${project}/daee-candidates?applicationId=${id}`,
    );
    expect(elsewhere.status).toBe(404);
    const wrongProject = await at(
      rpm,
      'get',
      `/projects/${otherProject}/daee-candidates?applicationId=${id}`,
    );
    expect(wrongProject.status).toBe(404);
    const volunteer = await at(
      await as(world.users.general),
      'get',
      `/projects/${project}/daee-candidates?applicationId=${id}`,
    );
    expect(volunteer.status).toBe(403);
  });
});

describe('a session whose area is a district', () => {
  it('lists and gives the দায়ী assigned on the district', async () => {
    const made = await draftProject(h, await as(world.users.pm), {
      programId: world.a1.program,
      code: 'SRT',
      year: 2026,
      name: { bn: 'জেলার স্বাবলম্বী', en: 'Self-reliance in a district' },
      source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const projectId = made.body.data.id as string;
    const form = await applicationProject(h, await as(world.users.monitoring), projectId, {
      workflow: 'implementation_evidence',
    });
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), projectId, world.dhaka.district, world.users.rpmDhaka],
    );
    const id = await application('female', 'implementation', {
      projectId,
      versionId: form.versionId,
    });
    const teacher = await daee('female', { projectId, region: world.dhaka.district });
    const rpm = await as(world.users.rpmDhaka);
    const list = await at(rpm, 'get', `/projects/${projectId}/daee-candidates?applicationId=${id}`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.data.map((c: { userId: string }) => c.userId)).toEqual([teacher]);
    const res = await assign(rpm, id, teacher);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.daee).toMatchObject({ userId: teacher });
  });
});
