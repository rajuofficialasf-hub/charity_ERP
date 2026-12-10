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

// The project dashboard: the work figures of one session inside what the reader reaches. A PM and
// the global roles read the whole session, an RPM and a Project Executive their areas of it; the
// area filter narrows inside that reach and never widens it.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
let finance: string;
/** A second district of the Dhaka division, with its upazila and union. */
let east: { district: string; upazila: string; union: string };
let volunteers: { general: string; daee: string; rangpur: string };
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

const APPROVED_AT = '2026-11-10T04:00:00Z';

async function volunteerOf(userId: string) {
  return (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId])
  ).rows[0]!.id;
}

async function place(parentId: string, level: string) {
  return f.insert(h.db, 'locations', {
    id: randomUUID(),
    parent_id: parentId,
    level,
    kind: level,
    code: `E-${randomUUID().slice(0, 8)}`,
    name_bn: 'পূর্ব',
    name_en: 'East',
  }) as Promise<string>;
}

beforeAll(async () => {
  h = await authHarness();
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
  finance = await make('staff')('finance_team');
  volunteers = {
    general: await volunteerOf(world.users.general),
    daee: await volunteerOf(world.users.daee),
    rangpur: await volunteerOf(world.users.rangpurVolunteer),
  };
  const district = await place(world.dhaka.division, 'district');
  const upazila = await place(district, 'upazila');
  east = { district, upazila, union: await place(upazila, 'union') };

  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled)
     VALUES ($1, $2, 'distribution', true)
     ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true`,
    [randomUUID(), world.a1.id],
  );
  await h.db.query(
    `INSERT INTO project_quotas (id, project_id, level, location_id, target) VALUES ($1, $2, 'district', $3, 25)`,
    [randomUUID(), world.a1.id, world.dhaka.district],
  );
  // the general volunteer leads a team of one
  const memberUser = await f.volunteerUser(h.db);
  const member = await f.volunteer(h.db, world.dhaka, memberUser);
  await h.db.query(
    `INSERT INTO volunteer_teams (id, project_id, lead_volunteer_id, member_volunteer_id, consent_status, consent_at, created_by)
     VALUES ($1, $2, $3, $4, 'accepted', now(), $5)`,
    [randomUUID(), world.a1.id, volunteers.general, member, world.users.general],
  );

  const app = async (
    loc: { division: string; district: string; union: string },
    owner: string,
    over: Record<string, unknown>,
  ) =>
    f.application(
      h.db,
      { project: world.a1, loc: loc as typeof world.dhaka },
      {
        beneficiary_id: await f.beneficiary(h.db, world.dhaka),
        owner_volunteer_id: owner,
        ...over,
      },
    );
  const approved = { approved_at: APPROVED_AT };
  const given = { ...approved, outcome: 'distributed' };
  const dhaka = world.dhaka;
  const dhakaEast = { division: dhaka.division, district: east.district, union: east.union };
  // Dhaka, the first district, brought by the general volunteer: 9 counted and a draft
  for (const over of [
    { status: 'submitted' },
    { status: 'under_review' },
    { status: 'reviewed' },
    { status: 'waitlisted' },
    { status: 'rejected' },
    { status: 'approved', ...approved },
    { status: 'implementation', ...given },
    { status: 'completed', ...given },
    { status: 'implementation', ...approved, outcome: 'absent' },
    { status: 'draft', beneficiary_id: null },
  ])
    await app(dhaka, volunteers.general, over);
  // Dhaka, the second district, brought by the দায়ী: 3
  for (const over of [
    { status: 'submitted' },
    { status: 'completed', ...given },
    { status: 'implementation', ...approved, outcome: 'later' },
  ])
    await app(dhakaEast, volunteers.daee, over);
  // Rangpur: 4
  for (const over of [
    { status: 'submitted' },
    { status: 'approved', ...approved },
    { status: 'completed', ...given },
    { status: 'implementation', ...approved, outcome: 'partial' },
  ])
    await app(world.rangpur, volunteers.rangpur, over);
});
afterAll(async () => h.close());

type Filter = Record<string, string | number>;
const dashboard = (s: Session, projectId: string, query: Filter = {}) =>
  api().get(`/api/v1/projects/${projectId}/dashboard`).query(query).set(bearer(s));
const areas = (s: Session, projectId: string, query: Filter = {}) =>
  api().get(`/api/v1/projects/${projectId}/dashboard/areas`).query(query).set(bearer(s));
const people = (s: Session, projectId: string, query: Filter = {}) =>
  api().get(`/api/v1/projects/${projectId}/dashboard/volunteers`).query(query).set(bearer(s));

const funnelOf = (body: { data: { funnel: { state: string; count: number }[] } }) =>
  Object.fromEntries(body.data.funnel.map((s) => [s.state, s.count]));
const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

const WHOLE = {
  reach: 'whole',
  applications: 16,
  approved: 9,
  waitlisted: 1,
  rejected: 1,
  distribution: { distributed: 3, photosMissing: 1, absentOrLater: 3, notDistributed: 0 },
  volunteers: { active: 3, teams: 1 },
};
const DHAKA = {
  reach: 'area',
  applications: 12,
  approved: 6,
  waitlisted: 1,
  rejected: 1,
  distribution: { distributed: 2, photosMissing: 1, absentOrLater: 2, notDistributed: 0 },
  volunteers: { active: 2, teams: 1 },
};

describe('the work figures of a session', () => {
  it('gives the PM and the global roles the whole session, each state in the order of the work', async () => {
    const res = await dashboard(await as(world.users.pm), world.a1.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ projectId: world.a1.id, status: 'active', ...WHOLE });
    expect(res.body.data.funnel.map((s: { state: string }) => s.state)).toEqual([
      'needs_verification',
      'submitted',
      'under_review',
      'reviewed',
      'approved',
      'implementation',
      'completed',
      'closed',
    ]);
    const funnel = funnelOf(res.body);
    expect(funnel).toEqual({
      needs_verification: 0,
      submitted: 3,
      under_review: 1,
      reviewed: 1,
      approved: 2,
      implementation: 4,
      completed: 3,
      closed: 0,
    });
    // a draft is nobody's work yet; every other application is in exactly one place
    expect(sum(funnel) + res.body.data.waitlisted + res.body.data.rejected).toBe(
      res.body.data.applications,
    );
    for (const userId of [world.users.head, world.users.admin, world.users.monitoring]) {
      const other = await dashboard(await as(userId), world.a1.id);
      expect(other.status).toBe(200);
      expect(other.body.data).toEqual(res.body.data);
    }
  });

  it('gives an RPM and a Project Executive the figures of their area only', async () => {
    const res = await dashboard(await as(world.users.rpmDhaka), world.a1.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject(DHAKA);
    expect(funnelOf(res.body)).toMatchObject({
      submitted: 2,
      under_review: 1,
      reviewed: 1,
      approved: 1,
      implementation: 3,
      completed: 2,
    });
    const executive = await dashboard(await as(world.users.executive), world.a1.id);
    expect(executive.status).toBe(200);
    expect(executive.body.data).toEqual(res.body.data);

    const rangpur = await dashboard(await as(world.users.rpmRangpur), world.a1.id);
    expect(rangpur.body.data).toMatchObject({
      reach: 'area',
      applications: 4,
      approved: 3,
      waitlisted: 0,
      rejected: 0,
      distribution: { distributed: 1, photosMissing: 0, absentOrLater: 1, notDistributed: 0 },
      volunteers: { active: 1, teams: 0 },
    });
    expect(funnelOf(rangpur.body)).toMatchObject({ submitted: 1, approved: 1, completed: 1 });
  });

  it('narrows by the area filter inside the reach and never widens it', async () => {
    const pm = await as(world.users.pm);
    const eastOnly = await dashboard(pm, world.a1.id, { districtId: east.district });
    expect(eastOnly.body.data).toMatchObject({
      reach: 'whole',
      applications: 3,
      approved: 2,
      distribution: { distributed: 1, photosMissing: 0, absentOrLater: 1, notDistributed: 0 },
    });
    expect(funnelOf(eastOnly.body)).toMatchObject({
      submitted: 1,
      implementation: 1,
      completed: 1,
    });
    const division = await dashboard(pm, world.a1.id, { divisionId: world.dhaka.division });
    expect(division.body.data).toMatchObject({ ...DHAKA, reach: 'whole' });
    const upazila = await dashboard(pm, world.a1.id, { upazilaId: east.upazila });
    expect(upazila.body.data.applications).toBe(3);
    const union = await dashboard(pm, world.a1.id, { unionId: world.dhaka.union });
    expect(union.body.data.applications).toBe(9);

    const rpm = await as(world.users.rpmDhaka);
    const inside = await dashboard(rpm, world.a1.id, { unionId: world.dhaka.union });
    expect(inside.body.data).toMatchObject({ reach: 'area', applications: 9, approved: 4 });
    // another RPM's division answers nothing, as if nobody worked there
    const outside = await dashboard(rpm, world.a1.id, { divisionId: world.rangpur.division });
    expect(outside.status).toBe(200);
    expect(outside.body.data).toMatchObject({
      reach: 'area',
      applications: 0,
      approved: 0,
      waitlisted: 0,
      rejected: 0,
      distribution: { distributed: 0, photosMissing: 0, absentOrLater: 0, notDistributed: 0 },
      volunteers: { active: 0, teams: 0 },
    });
    expect(sum(funnelOf(outside.body))).toBe(0);
    expect((await dashboard(rpm, world.a1.id, { divisionId: 'x' })).status).toBe(422);
    expect((await dashboard(rpm, world.a1.id, { region: world.dhaka.division })).status).toBe(400);
  });

  it('answers zeros for a session without applications and no distribution figures without that part', async () => {
    const res = await dashboard(await as(world.users.pm), world.a2.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      projectId: world.a2.id,
      reach: 'whole',
      applications: 0,
      approved: 0,
      waitlisted: 0,
      rejected: 0,
      distribution: null,
      volunteers: { active: 1, teams: 0 },
    });
    expect(sum(funnelOf(res.body))).toBe(0);
    const draft = await f.project(h.db, { program_id: world.a1.program, status: 'draft' });
    const empty = await dashboard(await as(world.users.pm), draft.id);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toMatchObject({
      status: 'draft',
      applications: 0,
      distribution: null,
      volunteers: { active: 0, teams: 0 },
    });
  });

  it('refuses a volunteer, hides a session outside the reach and asks for a login', async () => {
    for (const path of ['', '/areas', '/volunteers']) {
      const url = (id: string) => `/api/v1/projects/${id}/dashboard${path}`;
      expect((await api().get(url(world.a1.id))).status).toBe(401);
      const volunteer = await as(world.users.general);
      expect((await api().get(url(world.a1.id)).set(bearer(volunteer))).status).toBe(403);
      // no area on that session, another program's session, a session that does not exist
      for (const [userId, id] of [
        [world.users.rpmDhaka, world.b1.id],
        [world.users.pm, world.b1.id],
        [world.users.outsider, world.a1.id],
        [world.users.pm, randomUUID()],
      ] as const) {
        const res = await api()
          .get(url(id))
          .set(bearer(await as(userId)));
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('permission.not_found');
      }
    }
  });

  it('refuses the Finance Team, which reads the money and not the work', async () => {
    const token = await as(finance);
    for (const path of ['', '/areas', '/volunteers']) {
      const res = await api()
        .get(`/api/v1/projects/${world.a1.id}/dashboard${path}`)
        .set(bearer(token));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('permission.denied');
    }
  });

  it('refuses a volunteer even when the permission was given to them on the session', async () => {
    const given = await account(h.db, { kind: 'volunteer' });
    accounts.set(given.id, given);
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, 'dashboard.project.view', 'grant', 'PROJECT', $3, 'Test grant', $4)`,
      [randomUUID(), given.id, world.a1.id, world.users.head],
    );
    const volunteer = await as(given.id);
    for (const path of ['', '/areas', '/volunteers']) {
      const res = await api()
        .get(`/api/v1/projects/${world.a1.id}/dashboard${path}`)
        .set(bearer(volunteer));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('permission.denied');
    }
  });
});

describe('the area table', () => {
  type Row = {
    locationId: string;
    level: string;
    target: number | null;
    applications: number;
    approved: number;
    distributed: number;
    volunteers: number;
  };
  const byPlace = (body: { data: Row[] }) =>
    Object.fromEntries(body.data.map((r) => [r.locationId, r]));

  it('lists the areas of the session for the PM, and only the own area for an RPM', async () => {
    const res = await areas(await as(world.users.pm), world.a1.id);
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 2, limit: 25 });
    const rows = byPlace(res.body);
    expect(rows[world.dhaka.division]).toMatchObject({
      level: 'division',
      name: { bn: 'বিভাগ', en: 'Division' },
      target: null,
      applications: 12,
      approved: 6,
      distributed: 2,
      volunteers: 2,
    });
    expect(rows[world.rangpur.division]).toMatchObject({
      applications: 4,
      approved: 3,
      distributed: 1,
      volunteers: 1,
    });
    const own = await areas(await as(world.users.rpmDhaka), world.a1.id);
    expect(own.body.meta.total).toBe(1);
    expect(own.body.data).toEqual([rows[world.dhaka.division]]);
    const executive = await areas(await as(world.users.executive), world.a1.id);
    expect(executive.body.data).toEqual(own.body.data);
  });

  it('opens an area into its districts, upazilas and unions as the filter narrows', async () => {
    const pm = await as(world.users.pm);
    const districts = await areas(pm, world.a1.id, { divisionId: world.dhaka.division });
    expect(districts.body.meta.total).toBe(2);
    const rows = byPlace(districts.body);
    expect(rows[world.dhaka.district]).toMatchObject({
      level: 'district',
      target: 25,
      applications: 9,
      approved: 4,
      distributed: 1,
      volunteers: 2,
    });
    expect(rows[east.district]).toMatchObject({
      target: null,
      name: { bn: 'পূর্ব', en: 'East' },
      applications: 3,
      approved: 2,
      distributed: 1,
      volunteers: 0,
    });
    const upazilas = await areas(pm, world.a1.id, { districtId: east.district });
    expect(upazilas.body.data).toEqual([
      expect.objectContaining({ locationId: east.upazila, level: 'upazila', applications: 3 }),
    ]);
    const unions = await areas(pm, world.a1.id, { upazilaId: east.upazila });
    expect(unions.body.data).toEqual([
      expect.objectContaining({ locationId: east.union, level: 'union', applications: 3 }),
    ]);
    const one = await areas(pm, world.a1.id, { unionId: east.union });
    expect(one.body.data).toEqual(unions.body.data);
  });

  it('counts an area of a district by that district, though the stored region is its division', async () => {
    // a session whose one area is a district: its applications keep the division as their region
    const session = world.a2.id;
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), session, world.dhaka.district, world.users.rpmDhaka],
    );
    await h.db.query(
      `INSERT INTO project_components (id, project_id, component_key, enabled)
       VALUES ($1, $2, 'distribution', true)
       ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true`,
      [randomUUID(), session],
    );
    for (const over of [
      { status: 'submitted' },
      { status: 'approved', approved_at: APPROVED_AT },
      { status: 'completed', approved_at: APPROVED_AT, outcome: 'distributed' },
    ])
      await f.application(
        h.db,
        { project: world.a2, loc: world.dhaka },
        {
          beneficiary_id: await f.beneficiary(h.db, world.dhaka),
          owner_volunteer_id: volunteers.general,
          ...over,
        },
      );
    const res = await areas(await as(world.users.pm), session);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        locationId: world.dhaka.district,
        level: 'district',
        applications: 3,
        approved: 2,
        distributed: 1,
      }),
    ]);
    // the RPM of that district reads the same work (the fixture's assignment names the division,
    // no area of this session, so only the application counts are compared)
    const own = await areas(await as(world.users.rpmDhaka), session);
    expect(own.body.data).toEqual([
      expect.objectContaining({
        locationId: world.dhaka.district,
        applications: 3,
        approved: 2,
        distributed: 1,
      }),
    ]);
  });

  it('pages, and shows an RPM nothing of a division that is not theirs', async () => {
    const pm = await as(world.users.pm);
    const first = await areas(pm, world.a1.id, { limit: 1 });
    const second = await areas(pm, world.a1.id, { limit: 1, page: 2 });
    expect(first.body.meta).toMatchObject({ total: 2, limit: 1 });
    expect(first.body.data).toHaveLength(1);
    expect(second.body.data).toHaveLength(1);
    expect([first.body.data[0].locationId, second.body.data[0].locationId].sort()).toEqual(
      [world.dhaka.division, world.rangpur.division].sort(),
    );
    expect((await areas(pm, world.a1.id, { limit: 1, page: 3 })).body.data).toEqual([]);
    expect((await areas(pm, world.a1.id, { limit: 500 })).status).toBe(422);

    const rpm = await as(world.users.rpmRangpur);
    const foreign = await areas(rpm, world.a1.id, { divisionId: world.dhaka.division });
    expect(foreign.status).toBe(200);
    expect(foreign.body.data).toEqual([]);
    expect(foreign.body.meta.total).toBe(0);
  });
});

describe('the volunteer table', () => {
  type Row = {
    volunteerId: string;
    name: string;
    applications: number;
    approved: number;
    distributed: number;
    lastWorkAt: string | null;
  };
  const byVolunteer = (body: { data: Row[] }) =>
    Object.fromEntries(body.data.map((r) => [r.volunteerId, r]));

  it('lists the volunteers of the reach with what each brought, had approved and distributed', async () => {
    const res = await people(await as(world.users.pm), world.a1.id);
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 3, limit: 25 });
    const rows = byVolunteer(res.body);
    expect(rows[volunteers.general]).toMatchObject({
      applications: 9,
      approved: 4,
      distributed: 1,
    });
    expect(rows[volunteers.daee]).toMatchObject({ applications: 3, approved: 2, distributed: 1 });
    expect(rows[volunteers.rangpur]).toMatchObject({
      applications: 4,
      approved: 3,
      distributed: 1,
    });
    for (const row of res.body.data as Row[]) {
      expect(row.name).toEqual(expect.any(String));
      expect(row.lastWorkAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      // a name and counts: nothing an official section holds, no contact, no identity
      expect(Object.keys(row).sort()).toEqual([
        'applications',
        'approved',
        'distributed',
        'lastWorkAt',
        'name',
        'region',
        'volunteerId',
      ]);
    }

    const own = await people(await as(world.users.rpmDhaka), world.a1.id);
    expect(own.body.meta.total).toBe(2);
    expect(Object.keys(byVolunteer(own.body)).sort()).toEqual(
      [volunteers.general, volunteers.daee].sort(),
    );
    const other = await people(await as(world.users.rpmRangpur), world.a1.id);
    expect(Object.keys(byVolunteer(other.body))).toEqual([volunteers.rangpur]);
  });

  it('pages and narrows by the area filter inside the reach', async () => {
    const pm = await as(world.users.pm);
    const first = await people(pm, world.a1.id, { limit: 2 });
    const second = await people(pm, world.a1.id, { limit: 2, page: 2 });
    expect(first.body.data).toHaveLength(2);
    expect(second.body.data).toHaveLength(1);
    const seen = [...first.body.data, ...second.body.data].map((r: Row) => r.volunteerId);
    expect(new Set(seen).size).toBe(3);

    const rangpur = await people(pm, world.a1.id, { divisionId: world.rangpur.division });
    expect(Object.keys(byVolunteer(rangpur.body))).toEqual([volunteers.rangpur]);
    const rpm = await as(world.users.rpmDhaka);
    const outside = await people(rpm, world.a1.id, { divisionId: world.rangpur.division });
    expect(outside.body.data).toEqual([]);
    expect(outside.body.meta.total).toBe(0);
  });

  it('dates the last work by the applications the table counts', async () => {
    // Dhaka's general volunteer worked on an application of Rangpur after everything else
    const { rows } = await h.db.query<{ id: string }>(
      `SELECT id FROM applications
        WHERE project_id = $1 AND region_location_id = $2 AND status = 'approved'`,
      [world.a1.id, world.rangpur.division],
    );
    const LATER = '2031-01-01T06:00:00.000Z';
    await h.db.query(
      `INSERT INTO activities (id, project_id, application_id, type, done_by, done_at)
       VALUES ($1, $2, $3, 'distribution', $4, $5)`,
      [randomUUID(), world.a1.id, rows[0]!.id, world.users.general, LATER],
    );
    const lastOf = async (userId: string, query: Filter = {}) =>
      byVolunteer((await people(await as(userId), world.a1.id, query)).body)[volunteers.general]!
        .lastWorkAt;
    expect(await lastOf(world.users.pm)).toBe(LATER);
    // the RPM of Dhaka does not reach that application, so its work is not theirs to read
    const own = await lastOf(world.users.rpmDhaka);
    expect(own).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(own).not.toBe(LATER);
    // and a table narrowed to Dhaka dates the work inside Dhaka
    expect(await lastOf(world.users.pm, { divisionId: world.dhaka.division })).toBe(own);
  });
});

describe('the whole counts of a session', () => {
  it('count the applications whose work is complete', async () => {
    const res = await api()
      .get(`/api/v1/projects/${world.a1.id}/summary`)
      .set(bearer(await as(world.users.rpmRangpur)));
    expect(res.status).toBe(200);
    // the whole session for everyone who holds the overview, the other RPM's area too
    expect(res.body.data).toMatchObject({ applications: 16, approved: 9, completed: 3 });
  });
});
