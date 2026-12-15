import { randomUUID } from 'node:crypto';
import { isoDateInDhaka } from '@css/shared/format';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { syncReferenceLists } from '../../src/services/reference-lists-sync.js';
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

// The support money of a self-reliance family: it goes to the beneficiary only once their latest
// final exam in the project is passed, at the project's cost per beneficiary, and the office pays
// from the list of the passed families still waiting for it.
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
let daeeOfficial: string;
let finance: string;
let codes = 0;

const COST = '5000.00';
const DAY = 24 * 60 * 60 * 1000;
/** The Dhaka date some days from the test clock's today (negative for the past). */
const day = (offset: number) => isoDateInDhaka(new Date(h.clock.now().getTime() + offset * DAY));

/** An approved application of the general volunteer for a new person in Dhaka. */
const application = async () => {
  const person = await beneficiary(h.db, world.dhaka, { gender_code: 'male' });
  const approved = new Date(h.clock.now().getTime() - 30 * DAY);
  return applicationRow(h.db, {
    projectId: project,
    versionId,
    loc: world.dhaka,
    status: 'implementation',
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(fakeNid(), fakeMobile(), world.dhaka),
    over: { submitted_at: approved, reviewed_at: approved, approved_at: approved },
  });
};

/** An approved application whose family has its Local দায়ী, so the classes have started. */
const taught = async () => {
  const id = await application();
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
  const rpm = await as(world.users.rpmDhaka);
  const etag = (await at(rpm, 'get', `/applications/${id}`)).headers.etag as string;
  const res = await at(rpm, 'put', `/applications/${id}/daee`)
    .set('If-Match', etag)
    .send({ volunteerUserId: a.id });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return id;
};

const exam = async (id: string, type: 'initial' | 'final', heldOn: string, passed: boolean) => {
  const res = await at(await as(daeeOfficial), 'post', `/applications/${id}/exam-results`).send({
    clientUuid: randomUUID(),
    type,
    heldOn,
    passed,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};

/** A family that passed its initial and its final exam. */
const passed = async () => {
  const id = await taught();
  await exam(id, 'initial', day(-20), true);
  await exam(id, 'final', day(-5), true);
  return id;
};

const support = (applicationId: string, amount = COST) => {
  codes += 1;
  return {
    paidOn: day(0),
    amount,
    methodCode: 'bkash',
    transactionId: `SRP${String(codes).padStart(4, '0')}`,
    type: 'beneficiary_support',
    applicationId,
  };
};
const pay = async (s: Session, body: object) =>
  at(s, 'post', `/projects/${project}/payments`).set('Idempotency-Key', randomUUID()).send(body);

const stageOf = async (id: string) =>
  (await h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [id]))
    .rows[0]!.stage;
const ledger = async (applicationId: string) =>
  (
    await h.db.query<{ amount: string }>(
      `SELECT amount::text AS amount FROM budget_ledger WHERE application_id = $1 AND bucket = 'beneficiary_support'`,
      [applicationId],
    )
  ).rows.map((r) => r.amount);
const notices = async (userId: string, key: string) =>
  (
    await h.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND template_key = $2`,
      [userId, key],
    )
  ).rows[0]!.n;
const due = async (s: Session) => {
  const res = await at(s, 'get', `/projects/${project}/support-due?limit=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.map((r: { applicationId: string }) => r.applicationId) as string[];
};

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
  await syncReferenceLists(h.container.prisma);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'SUP',
    year: 2026,
    name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
    source: { kind: 'workflow', workflowKey: 'implementation_evidence' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'implementation_evidence',
  }));
  await h.db.query(`UPDATE projects SET cost_per_beneficiary = $2 WHERE id = $1`, [project, COST]);
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  for (const [division, rpm] of [
    [world.dhaka.division, world.users.rpmDhaka],
    [world.rangpur.division, world.users.rpmRangpur],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), project, division, rpm],
    );
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', '{}', $5, 'accepted')`,
    [randomUUID(), project, generalVolunteer, world.dhaka.division, world.users.rpmDhaka],
  );
  daeeOfficial = await make('staff')('official_daee');
  finance = await make('staff')('finance_team');
  for (const [userId, role] of [
    [daeeOfficial, 'official_daee'],
    [world.users.executive, 'project_executive'],
  ] as const)
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, extra_permissions, granted_by)
       VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
      [randomUUID(), project, userId, role, world.dhaka.division, world.users.rpmDhaka],
    );
});
afterAll(async () => h.close());

describe('the exam-gated support payment', () => {
  it('pays a passed beneficiary at the project’s cost, books it and tells the volunteer and the accounts', async () => {
    const id = await passed();
    const exec = await as(world.users.executive);
    expect(await due(exec)).toContain(id);

    const paid = await pay(exec, support(id));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(paid.body.data).toMatchObject({
      applicationId: id,
      type: 'beneficiary_support',
      amount: COST,
      methodCode: 'bkash',
    });
    expect(await ledger(id)).toEqual([COST]);
    expect(await stageOf(id)).toBe('payment');
    expect(await notices(world.users.general, 'support_paid')).toBeGreaterThan(0);
    expect(await notices(finance, 'support_paid_office')).toBeGreaterThan(0);
    expect(await notices(finance, 'support_paid')).toBe(0);
    // paid once: it leaves the list, and a second payment is refused
    expect(await due(exec)).not.toContain(id);
    const twice = await pay(exec, support(id));
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('payment.support_already_paid');
  });

  it('refuses a family without a final, with a failed final, or failed after a pass', async () => {
    const exec = await as(world.users.executive);
    const noFinal = await taught();
    await exam(noFinal, 'initial', day(-20), true);
    const failed = await taught();
    await exam(failed, 'initial', day(-20), true);
    await exam(failed, 'final', day(-5), false);
    const failedAgain = await passed();
    await exam(failedAgain, 'final', day(-1), false);

    for (const id of [noFinal, failed, failedAgain]) {
      const res = await pay(exec, support(id));
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.error.code).toBe('payment.exam_not_passed');
      expect(await ledger(id)).toEqual([]);
      expect(await due(exec)).not.toContain(id);
    }
  });

  it('refuses an amount other than the project’s cost per beneficiary', async () => {
    const id = await passed();
    const res = await pay(await as(world.users.executive), support(id, '4500.00'));
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(res.body.error.code).toBe('payment.amount_not_project_cost');
    expect(await ledger(id)).toEqual([]);
    expect(await stageOf(id)).toBe('final_exam');
  });

  it('refuses an advance, which would pass around the exam and the cost', async () => {
    const id = await passed();
    const res = await pay(await as(world.users.executive), { ...support(id), type: 'advance' });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error.code).toBe('payment.advance_not_allowed');
  });

  it('lists the waiting families only inside the reader’s reach', async () => {
    const id = await passed();
    const rpmDhaka = await as(world.users.rpmDhaka);
    const list = await at(rpmDhaka, 'get', `/projects/${project}/support-due`);
    expect(list.status).toBe(200);
    const row = list.body.data.find((r: { applicationId: string }) => r.applicationId === id);
    expect(row).toMatchObject({ applicationId: id, passedOn: day(-5), amount: COST });
    expect(typeof row.beneficiaryName).toBe('string');
    // the Rangpur RPM reaches the project, not the Dhaka families
    expect(await due(await as(world.users.rpmRangpur))).not.toContain(id);
    // and pays none of them
    const res = await pay(await as(world.users.rpmRangpur), support(id));
    expect(res.status).toBe(404);
  });

  it('refuses the list to a volunteer and to an official outside the project', async () => {
    const volunteerList = await at(
      await as(world.users.general),
      'get',
      `/projects/${project}/support-due`,
    );
    expect(volunteerList.status).toBe(403);
    // a Project Executive of another program's project
    const outsider = await at(
      await as(world.users.outsider),
      'get',
      `/projects/${project}/support-due`,
    );
    expect(outsider.status).toBe(404);
  });
});
