import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  type Session,
} from './support/auth-app.js';
import * as f from './support/fixtures.js';

// The official view of one volunteer: protected parts per record and per class, the team and the
// action flags.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

beforeAll(async () => {
  h = await authHarness();
  // the gender codes the reference sync gives every real database
  for (const code of ['male', 'female']) await f.referenceCode(h.db, 'gender', code);
  const make = (kind: 'staff' | 'volunteer') => async (role: string) => {
    const a = await account(h.db, { kind, role });
    accounts.set(a.id, a);
    return a.id;
  };
  world = await accessWorld(
    h.db,
    { staff: make('staff'), volunteerUser: make('volunteer') },
    { atWork: true },
  );
});
afterAll(async () => h.close());

type Tree = Awaited<ReturnType<typeof f.locationTree>>;
const BANK = { bank_name: 'Sample Bank', bank_account_number: '0001112223' };

async function someone(tree: Tree, state = 'active', volunteer: Record<string, unknown> = {}) {
  const a = await account(h.db, { kind: 'volunteer', state });
  const volunteerId = await f.volunteer(h.db, tree, a.id, {
    blood_group: 'O+',
    date_of_birth: '1990-05-17',
    ...BANK,
    ...volunteer,
  });
  return { account: a, volunteerId };
}

async function staff(role: string) {
  return login(h, await account(h.db, { role }));
}

/** An official with a place in a division on a project at work, so the volunteers there are theirs to see. */
async function placed(role: string, tree: Tree) {
  const a = await account(h.db, { role });
  const project = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, granted_by)
     VALUES ($1, $2, $3, $4, $5, $3)`,
    [randomUUID(), project.id, a.id, role, tree.division],
  );
  return login(h, a);
}

const profile = (s: Session | null, volunteerId: string) => {
  const req = api().get(`/api/v1/volunteers/${volunteerId}`);
  return s ? req.set(bearer(s)) : req;
};
const volunteerIdOf = async (userId: string) =>
  (await h.db.query('SELECT id FROM volunteers WHERE user_id = $1', [userId])).rows[0].id as string;

const IDENTITY = [
  'nid',
  'nidPhotoFileId',
  'nidPhotoBackFileId',
  'bloodGroup',
  'dateOfBirth',
  'bank',
];

describe('the protected parts of a volunteer profile', () => {
  it('reach the RPM inside the region, and not where only the tab was given wider', async () => {
    const dhaka = await someone(world.dhaka);
    const rangpur = await someone(world.rangpur);
    // an RPM of Dhaka on a project at work, given the tab of Rangpur too in the panel: the
    // identity still follows the own region
    const account_ = await account(h.db, { role: 'regional_program_manager' });
    const project = await f.project(h.db, { status: 'active' });
    await h.db.query(
      'INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)',
      [randomUUID(), project.id, world.dhaka.division, account_.id],
    );
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, 'volunteer.view_all', 'grant', 'REGION', $3, 'Test grant', $4)`,
      [randomUUID(), account_.id, world.rangpur.division, world.users.head],
    );
    const rpm = await login(h, account_);
    const here = (await profile(rpm, dhaka.volunteerId)).body.data;
    expect(here).toMatchObject({
      id: dhaka.volunteerId,
      nid: expect.any(String),
      bloodGroup: 'O+',
      dateOfBirth: '1990-05-17',
      bank: { bankName: 'Sample Bank', accountNumber: '0001112223' },
    });
    const there = await profile(rpm, rangpur.volunteerId);
    expect(there.status).toBe(200);
    for (const key of IDENTITY) expect(there.body.data, key).not.toHaveProperty(key);
    // the rest of the profile is there
    expect(there.body.data).toMatchObject({
      id: rangpur.volunteerId,
      fatherName: expect.any(String),
    });
  });

  it('reach the Monitoring Team everywhere and never an Official দায়ী', async () => {
    const rangpur = await someone(world.rangpur);
    const monitoring = await as(world.users.monitoring);
    expect((await profile(monitoring, rangpur.volunteerId)).body.data).toMatchObject({
      nid: expect.any(String),
      bank: { bankName: 'Sample Bank' },
    });
    const daee = await placed('official_daee', world.rangpur);
    const seen = (await profile(daee, rangpur.volunteerId)).body.data;
    expect(seen.id).toBe(rangpur.volunteerId);
    for (const key of IDENTITY) expect(seen, key).not.toHaveProperty(key);
  });

  it('answer 404 outside the areas of the projects at work', async () => {
    const dhaka = await someone(world.dhaka);
    const rangpur = await someone(world.rangpur);
    const nowhere = await someone(await f.locationTree(h.db));
    const rpm = await as(world.users.rpmDhaka);
    expect((await profile(rpm, dhaka.volunteerId)).status).toBe(200);
    expect((await profile(rpm, rangpur.volunteerId)).status).toBe(404);
    // an official with no place on any project reaches nobody
    const daee = await staff('official_daee');
    expect((await profile(daee, dhaka.volunteerId)).status).toBe(404);
    // the PM reaches every area of the own program's projects at work, and no other place
    const pm = await as(world.users.pm);
    expect((await profile(pm, dhaka.volunteerId)).status).toBe(200);
    expect((await profile(pm, rangpur.volunteerId)).status).toBe(200);
    expect((await profile(pm, nowhere.volunteerId)).status).toBe(404);
  });

  it('send the category, the ratings and the blocklist reason only with their classes', async () => {
    const rated = await someone(world.dhaka, 'active', { category: 'B' });
    await h.db.query(
      `INSERT INTO volunteer_ratings (id, project_id, volunteer_id, work_kind, final_scores, finalized_by, finalized_at)
       VALUES ($1, $2, $3, 'application_distribution', '{"timeliness": 4}', $4, now())`,
      [randomUUID(), world.a1.id, rated.volunteerId, world.users.rpmDhaka],
    );
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by) VALUES ($1, 'volunteer', $2, 'Sample reason', $3)`,
      [randomUUID(), rated.volunteerId, world.users.rpmDhaka],
    );
    const rpm = await as(world.users.rpmDhaka);
    expect((await profile(rpm, rated.volunteerId)).body.data).toMatchObject({
      category: 'B',
      inactiveFlag: false,
      ratings: [
        {
          projectId: world.a1.id,
          workKind: 'application_distribution',
          finalScores: { timeliness: 4 },
          finalizedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        },
      ],
      blocklist: { blocked: true, reason: 'Sample reason', blockedAt: expect.any(String) },
    });
    // the Official দায়ী sees the volunteers of the area and the blocklist reason, but not the ratings
    const daee = await placed('official_daee', world.dhaka);
    const masked = (await profile(daee, rated.volunteerId)).body.data;
    for (const key of ['category', 'inactiveFlag', 'ratings'])
      expect(masked, key).not.toHaveProperty(key);
    expect(masked.blocklist).toEqual({
      blocked: true,
      reason: 'Sample reason',
      blockedAt: expect.any(String),
    });
    // a role outside the reason's class, given the volunteer tab in the panel, sees the block only
    const procurement = await account(h.db, { role: 'procurement_team' });
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, reason, granted_by)
       VALUES ($1, $2, 'volunteer.view_all', 'grant', 'GLOBAL', 'Test grant', $3)`,
      [randomUUID(), procurement.id, world.users.head],
    );
    const outside = (await profile(await login(h, procurement), rated.volunteerId)).body.data;
    expect(outside.blocklist).toEqual({ blocked: true, blockedAt: expect.any(String) });
  });
});

describe('the sections of a volunteer profile', () => {
  it('lists the active projects and the team with name, type and state only', async () => {
    const lead = await someone(world.dhaka);
    const member = await someone(world.dhaka, 'pending', {
      type: 'team_member',
      reference_volunteer_id: lead.volunteerId,
    });
    const head = await as(world.users.head);
    const data = (await profile(head, lead.volunteerId)).body.data;
    expect(data.team).toEqual([
      {
        id: member.volunteerId,
        displayName: expect.any(String),
        type: 'team_member',
        state: 'pending',
      },
    ]);
    const general = await volunteerIdOf(world.users.general);
    const projects = (await profile(head, general)).body.data.projects;
    expect(projects.map((p: { id: string }) => p.id).sort()).toEqual(
      [world.a1.id, world.a2.id].sort(),
    );
    expect(projects[0]).toMatchObject({ permissionSet: expect.any(String), isPaid: false });
    // each project names its kind of work, so the profile shows the parts of that work
    const { rows } = await h.db.query<{ key: string }>(
      `SELECT w.key FROM projects p JOIN workflow_definitions w ON w.id = p.workflow_definition_id
        WHERE p.id = $1`,
      [world.a1.id],
    );
    expect(projects.find((p: { id: string }) => p.id === world.a1.id).workflowKey).toBe(
      rows[0]!.key,
    );
    // and the components switched on, which bring those parts (the animals of donors and animals)
    await h.db.query(
      `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
       VALUES ($1, $2, 'donors_animals', true, '{}')
       ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true`,
      [randomUUID(), world.a1.id],
    );
    const again = (await profile(head, general)).body.data.projects;
    expect(again.find((p: { id: string }) => p.id === world.a1.id).components).toContain(
      'donors_animals',
    );
    expect(again.find((p: { id: string }) => p.id === world.a2.id).components).not.toContain(
      'donors_animals',
    );
  });
});

describe('the action flags of a volunteer profile', () => {
  it('allow approve and correction on a pending volunteer in scope only', async () => {
    const pending = await someone(world.dhaka, 'pending');
    const elsewhere = await someone(world.rangpur, 'pending');
    const rpm = await as(world.users.rpmDhaka);
    expect((await profile(rpm, pending.volunteerId)).body.data.actions).toMatchObject({
      approve: true,
      requestCorrection: true,
      unblock: false,
    });
    expect((await profile(rpm, elsewhere.volunteerId)).status).toBe(404);
    const active = await someone(world.dhaka);
    expect((await profile(rpm, active.volunteerId)).body.data.actions).toMatchObject({
      approve: false,
      block: true,
    });
  });

  it('allow unblock only on a blocked volunteer, and sessions where the session permission reaches', async () => {
    const blocked = await someone(world.dhaka);
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by) VALUES ($1, 'volunteer', $2, 'Reason', $3)`,
      [randomUUID(), blocked.volunteerId, world.users.rpmDhaka],
    );
    const rpm = await as(world.users.rpmDhaka);
    expect((await profile(rpm, blocked.volunteerId)).body.data.actions).toMatchObject({
      block: false,
      unblock: true,
    });
    // the RPM's session permission reaches the volunteers on its projects in its region
    const general = await volunteerIdOf(world.users.general);
    const flags = (await profile(rpm, general)).body.data.actions;
    expect(flags).toMatchObject({ viewSessions: true, revokeSessions: true });
    expect(
      (await api().get(`/api/v1/users/${world.users.general}/sessions`).set(bearer(rpm))).status,
    ).toBe(200);
    const rangpur = await volunteerIdOf(world.users.rangpurVolunteer);
    expect((await profile(rpm, rangpur)).status).toBe(404);
    expect(
      (await api().get(`/api/v1/users/${world.users.rangpurVolunteer}/sessions`).set(bearer(rpm)))
        .status,
    ).toBe(404);
  });

  it('do not offer approval of a blocklisted registration or one with a correction pending', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const blocked = await someone(world.dhaka, 'pending');
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by) VALUES ($1, 'volunteer', $2, 'Reason', $3)`,
      [randomUUID(), blocked.volunteerId, world.users.rpmDhaka],
    );
    expect((await profile(rpm, blocked.volunteerId)).body.data.actions).toMatchObject({
      approve: false,
      requestCorrection: true,
    });
    const correcting = await someone(world.dhaka, 'pending');
    await h.db.query(
      `INSERT INTO volunteer_change_requests (id, user_id, volunteer_id, kind, field, status, requested_by)
       VALUES ($1, (SELECT user_id FROM volunteers WHERE id = $2), $2, 'registration_correction', 'name', 'open', $3)`,
      [randomUUID(), correcting.volunteerId, world.users.rpmDhaka],
    );
    expect((await profile(rpm, correcting.volunteerId)).body.data.actions).toMatchObject({
      // still the RPM's to decide: the review stays open with approval held back
      review: true,
      approve: false,
      requestCorrection: false,
    });
  });

  it('are all false for an Official দায়ী', async () => {
    const pending = await someone(world.dhaka, 'pending');
    const daee = await placed('official_daee', world.dhaka);
    expect((await profile(daee, pending.volunteerId)).body.data.actions).toEqual({
      review: false,
      approve: false,
      requestCorrection: false,
      block: false,
      unblock: false,
      viewSessions: false,
      revokeSessions: false,
      setGender: false,
    });
  });
});

describe('access to a volunteer profile', () => {
  it('answers 404 for an unknown id, 422 for a bad one, 403 to a volunteer and 401 without a sign-in', async () => {
    const head = await as(world.users.head);
    const unknown = await profile(head, randomUUID());
    expect(unknown.status).toBe(404);
    expect(unknown.headers['cache-control']).toBe('no-store');
    expect((await profile(head, 'me-or-not')).status).toBe(422);
    const target = await someone(world.dhaka);
    const volunteer = await as(world.users.general);
    expect((await profile(volunteer, target.volunteerId)).status).toBe(403);
    expect((await profile(null, target.volunteerId)).status).toBe(401);
  });
});

describe('the gender the office sets on a volunteer', () => {
  const setGender = (s: Session, volunteerId: string, gender: string) =>
    api().put(`/api/v1/volunteers/${volunteerId}/gender`).set(bearer(s)).send({ gender });
  const auditOf = async (volunteerId: string) =>
    (
      await h.db.query(
        `SELECT old, new FROM audit_log WHERE action = 'volunteer.gender_set' AND entity_id = $1
          ORDER BY created_at`,
        [volunteerId],
      )
    ).rows;

  it('is set and changed by the RPM of the region, shown on the profile, audited and read by the volunteer', async () => {
    const dhaka = await someone(world.dhaka);
    const rpm = await as(world.users.rpmDhaka);
    const before = await profile(rpm, dhaka.volunteerId);
    expect(before.body.data.gender).toBeNull();
    expect(before.body.data.actions.setGender).toBe(true);
    const set = await setGender(rpm, dhaka.volunteerId, 'female');
    expect(set.status).toBe(200);
    expect(set.body.data).toEqual({ id: dhaka.volunteerId, gender: 'female' });
    expect((await profile(rpm, dhaka.volunteerId)).body.data.gender).toBe('female');
    expect((await setGender(rpm, dhaka.volunteerId, 'male')).status).toBe(200);
    expect(await auditOf(dhaka.volunteerId)).toEqual([
      { old: { gender: null }, new: { gender: 'female' } },
      { old: { gender: 'female' }, new: { gender: 'male' } },
    ]);
    const own = await api()
      .get('/api/v1/volunteers/me')
      .set(bearer(await login(h, dhaka.account)));
    expect(own.status).toBe(200);
    expect(own.body.data.gender).toBe('male');
  });

  it('refuses an RPM of another region (404), the volunteer (403) and a value off the list (422)', async () => {
    const dhaka = await someone(world.dhaka);
    const other = await as(world.users.rpmRangpur);
    expect((await setGender(other, dhaka.volunteerId, 'female')).status).toBe(404);
    const self = await login(h, dhaka.account);
    expect((await setGender(self, dhaka.volunteerId, 'female')).status).toBe(403);
    const rpm = await as(world.users.rpmDhaka);
    expect((await setGender(rpm, dhaka.volunteerId, 'other')).status).toBe(422);
    expect(await auditOf(dhaka.volunteerId)).toEqual([]);
    const row = await h.db.query('SELECT gender_code FROM volunteers WHERE id = $1', [
      dhaka.volunteerId,
    ]);
    expect(row.rows[0].gender_code).toBeNull();
  });

  it('answers the same value again with 200 and an audit entry marked unchanged', async () => {
    const dhaka = await someone(world.dhaka);
    const rpm = await as(world.users.rpmDhaka);
    for (let i = 0; i < 2; i++) {
      const res = await setGender(rpm, dhaka.volunteerId, 'female');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ id: dhaka.volunteerId, gender: 'female' });
    }
    expect(await auditOf(dhaka.volunteerId)).toEqual([
      { old: { gender: null }, new: { gender: 'female' } },
      { old: { gender: 'female' }, new: { gender: 'female', unchanged: true } },
    ]);
  });

  it('refuses a closed account, which keeps the details it had (409)', async () => {
    const closed = await someone(world.dhaka, 'deactivated');
    const rpm = await as(world.users.rpmDhaka);
    expect((await profile(rpm, closed.volunteerId)).body.data.actions.setGender).toBe(false);
    const res = await setGender(rpm, closed.volunteerId, 'male');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('auth.account_deactivated');
    expect(await auditOf(closed.volunteerId)).toEqual([]);
  });
});
