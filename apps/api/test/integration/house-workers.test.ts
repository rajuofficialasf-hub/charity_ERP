import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedContext } from '../../seed/context.js';
import { seedReferenceLists } from '../../seed/sets/base/reference-lists.js';
import { seedWorkflows } from '../../seed/sets/base/workflows.js';
import { accessWorld } from './support/access-fixtures.js';
import {
  applicationProject,
  applicationRow,
  IDENTITY_ANSWERS,
  principalOf,
} from './support/applications.js';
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

// The two people of an approved house: the RPM gives up to fifty houses at once their paid
// volunteer, their Local দায়ী or both, each house on its own; the second person starts the work;
// and each of them then reaches their own houses alone.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
type Loc = typeof world.dhaka;

let project: string;
let versionId: string;
let generalVolunteer: string;

const house = async (
  opts: {
    gender?: 'female' | 'male';
    status?: string;
    loc?: Loc;
    nid?: string;
    on?: { projectId: string; versionId: string };
  } = {},
) => {
  const status = opts.status ?? 'implementation';
  const loc = opts.loc ?? world.dhaka;
  const nid = opts.nid ?? fakeNid();
  const person = await beneficiary(h.db, loc, { gender_code: opts.gender ?? 'male', nid });
  return applicationRow(h.db, {
    projectId: opts.on?.projectId ?? project,
    versionId: opts.on?.versionId ?? versionId,
    loc,
    status,
    beneficiaryId: person,
    ownerVolunteerId: generalVolunteer,
    createdByUserId: world.users.general,
    submittedBy: world.users.general,
    answers: IDENTITY_ANSWERS(nid, fakeMobile(), loc),
    over: {
      submitted_at: new Date(),
      ...(status === 'implementation' ? { reviewed_at: new Date(), approved_at: new Date() } : {}),
    },
  });
};

/** A volunteer working on the project, with the mark of a paid one when asked. */
const worker = async (
  opts: {
    type?: 'local_daee' | 'both' | 'general' | 'paid';
    gender?: 'female' | 'male' | null;
    paid?: boolean;
    loc?: Loc;
    /** The project and the area the assignment holds, the division of `loc` by default. */
    on?: { projectId: string; region: string };
  } = {},
) => {
  const type = opts.type ?? 'paid';
  const a = await account(h.db, { kind: 'volunteer', role: `volunteer_${type}` });
  accounts.set(a.id, a);
  const loc = opts.loc ?? world.dhaka;
  const volunteerId = await volunteer(h.db, loc, a.id, {
    type,
    gender_code: opts.gender === undefined ? 'male' : opts.gender,
  });
  const set = {
    paid: 'work_progress',
    general: 'application_distribution',
    local_daee: 'application_distribution_dawah',
    both: 'application_distribution_dawah',
  }[type];
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, extra_permissions, assigned_by, consent_status, is_paid)
     VALUES ($1, $2, $3, $4, $5, '{}', $6, 'accepted', $7)`,
    [
      randomUUID(),
      opts.on?.projectId ?? project,
      volunteerId,
      opts.on?.region ?? loc.division,
      set,
      world.users.rpmDhaka,
      opts.paid ?? type === 'paid',
    ],
  );
  return { userId: a.id, volunteerId };
};

const versionOf = async (id: string) => {
  const s = await as(world.users.monitoring);
  return (await api().get(`/api/v1/applications/${id}`).set(bearer(s))).headers.etag as string;
};
const give = async (
  s: Session,
  houses: string[],
  people: { paidVolunteerUserId?: string; daeeUserId?: string },
  opts: { key?: string; body?: object; projectId?: string } = {},
) => {
  const rows =
    opts.body ??
    ({
      houses: await Promise.all(
        houses.map(async (applicationId) => ({
          clientUuid: randomUUID(),
          applicationId,
          ifMatch: await versionOf(applicationId),
        })),
      ),
      ...people,
    } as object);
  return api()
    .put(`/api/v1/projects/${opts.projectId ?? project}/house-workers`)
    .set(bearer(s))
    .set('Idempotency-Key', opts.key ?? randomUUID())
    .send(rows);
};
const results = (body: { data: { results: { result: string; code: string | null }[] } }) =>
  body.data.results.map((r) => (r.result === 'done' ? 'done' : r.code));
const active = async (id: string) =>
  (
    await h.db.query<{ kind: string; assignee_user_id: string }>(
      `SELECT kind, assignee_user_id FROM work_assignments
        WHERE target_id = $1 AND active_to IS NULL ORDER BY kind`,
      [id],
    )
  ).rows.map((r) => [r.kind, r.assignee_user_id]);
const stageOf = async (id: string) =>
  (await h.db.query<{ stage: string | null }>('SELECT stage FROM applications WHERE id = $1', [id]))
    .rows[0]!.stage;
const notices = async (userId: string) =>
  (
    await h.db.query<{ params: Record<string, unknown> }>(
      `SELECT params FROM notifications WHERE user_id = $1 AND template_key = 'workers_assigned'`,
      [userId],
    )
  ).rows.map((r) => r.params);
/** Whether the permission of the user reaches the house. */
const reaches = async (userId: string, permission: string, applicationId: string) => {
  const principal = await principalOf(h.db, userId);
  const access = await h.container.access.load(userId);
  if (!access.grants.some((g) => g.permission === permission)) return false;
  const scope = await h.container.access.scopeFor(principal, access, permission, 'application');
  return h.container.access.reaches(scope, { applicationId });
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
  await seedReferenceLists(ctx);
  const made = await draftProject(h, await as(world.users.pm), {
    programId: world.a1.program,
    code: 'HSE',
    year: 2026,
    name: { bn: 'ঘর নির্মাণ', en: 'House construction' },
    source: { kind: 'workflow', workflowKey: 'construction' },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  project = made.body.data.id as string;
  ({ versionId } = await applicationProject(h, await as(world.users.monitoring), project, {
    workflow: 'construction',
  }));
  generalVolunteer = (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [
      world.users.general,
    ])
  ).rows[0]!.id;
  for (const [loc, rpm] of [
    [world.dhaka, world.users.rpmDhaka],
    [world.rangpur, world.users.rpmRangpur],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), project, loc.division, rpm],
    );
  await h.db.query(
    `INSERT INTO project_staff (id, project_id, user_id, role_key, area_location_id, granted_by)
     VALUES ($1, $2, $3, 'project_executive', $4, $5)`,
    [randomUUID(), project, world.users.executive, world.dhaka.division, world.users.rpmDhaka],
  );
});
afterAll(async () => h.close());

describe('giving houses their people', () => {
  it('gives several houses both people at once, starts their work and tells each person once', async () => {
    const houses = [await house(), await house({ gender: 'female' })];
    const paid = await worker();
    const daee = await worker({ type: 'local_daee', gender: 'female' });
    const res = await give(await as(world.users.rpmDhaka), houses, {
      paidVolunteerUserId: paid.userId,
      daeeUserId: daee.userId,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['done', 'done']);
    for (const id of houses) {
      expect(await active(id)).toEqual([
        ['local_daee', daee.userId],
        ['paid_volunteer', paid.userId],
      ]);
      expect(await stageOf(id)).toBe('worker_assigned');
    }
    for (const who of [paid, daee]) {
      const told = await notices(who.userId);
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ quantity: 2, projectId: project });
    }
  });

  it('starts the work only with the second person, and one person may hold both', async () => {
    const id = await house();
    const both = await worker({ type: 'local_daee', paid: true });
    const rpm = await as(world.users.rpmDhaka);
    expect(results((await give(rpm, [id], { daeeUserId: both.userId })).body)).toEqual(['done']);
    expect(await stageOf(id)).toBeNull();
    const second = await give(rpm, [id], { paidVolunteerUserId: both.userId });
    expect(results(second.body)).toEqual(['done']);
    expect(await stageOf(id)).toBe('worker_assigned');
    expect(await active(id)).toEqual([
      ['local_daee', both.userId],
      ['paid_volunteer', both.userId],
    ]);
  });

  it('puts a later paid volunteer in the place of the earlier one, with the change on the audit', async () => {
    const id = await house();
    const first = await worker();
    const later = await worker();
    const rpm = await as(world.users.rpmDhaka);
    await give(rpm, [id], { paidVolunteerUserId: first.userId });
    await give(rpm, [id], { paidVolunteerUserId: later.userId });
    expect(await active(id)).toEqual([['paid_volunteer', later.userId]]);
    const same = await give(rpm, [id], { paidVolunteerUserId: later.userId });
    expect(results(same.body)).toEqual(['done']);
    const audits = await h.db.query<{ old: object; new: object }>(
      `SELECT old, new FROM audit_log WHERE entity_id = $1 AND action = 'application.workers_assigned'
        ORDER BY created_at, id`,
      [id],
    );
    expect(audits.rows).toHaveLength(3);
    expect(audits.rows[1]).toMatchObject({
      old: { paidVolunteerUserId: first.userId },
      new: { paidVolunteerUserId: later.userId },
    });
    expect(audits.rows[2]!.new).toMatchObject({ unchanged: true });
    expect(await notices(later.userId)).toHaveLength(1);
    expect(await reaches(first.userId, 'progress.update', id)).toBe(false);
  });

  it('refuses a house on its own and lets the others stand', async () => {
    const good = await house();
    const woman = await house({ gender: 'female' });
    const waiting = await house({ status: 'reviewed' });
    const rangpur = await house({ loc: world.rangpur });
    const man = await worker({ type: 'local_daee', gender: 'male' });
    const res = await give(await as(world.users.rpmDhaka), [good, woman, waiting, rangpur], {
      daeeUserId: man.userId,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual([
      'done',
      'daee.gender_mismatch',
      'house.not_approved',
      'permission.not_found',
    ]);
    expect(await active(woman)).toEqual([]);
    expect((await notices(man.userId))[0]).toMatchObject({ quantity: 1 });

    const stale = await give(
      await as(world.users.rpmDhaka),
      [good],
      {},
      {
        body: {
          houses: [{ clientUuid: randomUUID(), applicationId: good, ifMatch: '"old"' }],
          daeeUserId: man.userId,
        },
      },
    );
    expect(stale.status, JSON.stringify(stale.body)).toBe(200);
    expect(results(stale.body)).toEqual(['conflict.stale_version']);

    // the Monitoring Team reaches both areas, so the person's own area is what refuses here
    const wide = await give(await as(world.users.monitoring), [rangpur], {
      daeeUserId: man.userId,
    });
    expect(wide.status, JSON.stringify(wide.body)).toBe(200);
    expect(results(wide.body)).toEqual(['house.worker_other_area']);
  });

  it('refuses a person who does not do that work on the project (422)', async () => {
    const id = await house();
    const rpm = await as(world.users.rpmDhaka);
    const unpaid = await worker({ type: 'local_daee' });
    const general = await worker({ type: 'general' });
    const blocked = await worker();
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by, active)
       VALUES ($1, 'volunteer', $2, 'পরীক্ষা', $3, true)`,
      [randomUUID(), blocked.volunteerId, world.users.rpmDhaka],
    );
    for (const userId of [unpaid.userId, general.userId, blocked.userId]) {
      const res = await give(rpm, [id], { paidVolunteerUserId: userId });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(res.body.error.code).toBe('house.not_paid_volunteer');
    }
    const daee = await give(rpm, [id], { daeeUserId: general.userId });
    expect(daee.status).toBe(422);
    expect(daee.body.error.code).toBe('daee.not_project_daee');
    expect(await active(id)).toEqual([]);
  });

  it('leaves the houses without their person once the work on the project ends, or the mark paid goes', async () => {
    const [one, two] = [await house(), await house()];
    const ending = await worker();
    const unmarked = await worker({ type: 'local_daee', paid: true });
    const rpm = await as(world.users.rpmDhaka);
    await give(rpm, [one], { paidVolunteerUserId: ending.userId, daeeUserId: unmarked.userId });
    await give(rpm, [two], { paidVolunteerUserId: unmarked.userId });
    const assignmentOf = async (volunteerId: string) =>
      (
        await h.db.query<{ id: string }>(
          'SELECT id FROM project_volunteers WHERE volunteer_id = $1 AND project_id = $2',
          [volunteerId, project],
        )
      ).rows[0]!.id;

    const ended = await api()
      .post(`/api/v1/project-volunteers/${await assignmentOf(ending.volunteerId)}/end`)
      .set(bearer(rpm))
      .send({ reason: 'পরীক্ষা' });
    expect(ended.status, JSON.stringify(ended.body)).toBeLessThan(300);
    expect(await active(one)).toEqual([['local_daee', unmarked.userId]]);

    const changed = await api()
      .patch(`/api/v1/project-volunteers/${await assignmentOf(unmarked.volunteerId)}`)
      .set(bearer(rpm))
      .send({ isPaid: false });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(await active(two)).toEqual([]);
    // the same person still teaches the family of the other house
    expect(await active(one)).toEqual([['local_daee', unmarked.userId]]);
    const again = await give(rpm, [one], { paidVolunteerUserId: ending.userId });
    expect(again.status).toBe(422);
  });

  it('answers a repeated request with the stored results', async () => {
    const id = await house();
    const paid = await worker();
    const rpm = await as(world.users.rpmDhaka);
    const key = randomUUID();
    const body = {
      houses: [{ clientUuid: randomUUID(), applicationId: id, ifMatch: await versionOf(id) }],
      paidVolunteerUserId: paid.userId,
    };
    const first = await give(rpm, [], {}, { key, body });
    const again = await give(rpm, [], {}, { key, body });
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data).toEqual(first.body.data);
    expect(await notices(paid.userId)).toHaveLength(1);
  });

  it('refuses an Executive without the grant and a volunteer (403), and hides another area or project (404)', async () => {
    const id = await house();
    const paid = await worker();
    const people = { paidVolunteerUserId: paid.userId };
    expect((await give(await as(world.users.executive), [id], people)).status).toBe(403);
    expect((await give(await as(world.users.general), [id], people)).status).toBe(403);
    expect((await give(await as(world.users.rpmRangpur), [id], people)).status).toBe(404);
    const rpm = await as(world.users.rpmDhaka);
    expect((await give(rpm, [id], people, { projectId: world.a1.id })).status).toBe(404);
    expect(await active(id)).toEqual([]);

    await h.db.query(
      `UPDATE project_staff SET extra_permissions = '{volunteer.assign_project}'
        WHERE project_id = $1 AND user_id = $2`,
      [project, world.users.executive],
    );
    const granted = await give(await as(world.users.executive), [id], people);
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    expect(results(granted.body)).toEqual(['done']);
  });

  it('refuses the দায়ী of a house through the self-reliance route (409)', async () => {
    const id = await house();
    const daee = await worker({ type: 'local_daee' });
    const res = await api()
      .put(`/api/v1/applications/${id}/daee`)
      .set(bearer(await as(world.users.rpmDhaka)))
      .set('If-Match', await versionOf(id))
      .send({ volunteerUserId: daee.userId });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
  });
});

describe('the people to choose from', () => {
  it('lists the paid volunteers and the দায়ীs of the area with their houses and how many fit', async () => {
    const houses = [await house(), await house({ gender: 'female' })];
    const paid = await worker();
    const man = await worker({ type: 'local_daee' });
    const far = await worker({ loc: world.rangpur });
    const rpm = await as(world.users.rpmDhaka);
    await give(rpm, [houses[0]!], { paidVolunteerUserId: paid.userId });
    const list = (s: Session, ids: string[]) =>
      api()
        .get(`/api/v1/projects/${project}/house-worker-candidates`)
        .query({ houseId: ids })
        .set(bearer(s));
    const res = await list(rpm, houses);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const of = (rows: { userId: string }[], id: string) => rows.find((r) => r.userId === id);
    const { paidVolunteers, daees } = res.body.data;
    expect(of(paidVolunteers, paid.userId)).toMatchObject({ activeCount: 1, fits: 2 });
    expect(of(paidVolunteers, man.userId)).toBeUndefined();
    expect(of(paidVolunteers, far.userId)).toBeUndefined();
    expect(of(daees, man.userId)).toMatchObject({ activeCount: 0, fits: 1 });
    expect((await list(await as(world.users.rpmRangpur), houses)).status).toBe(404);
    expect((await list(await as(world.users.general), houses)).status).toBe(403);
  });
});

describe('a session whose area is a district', () => {
  // The project's area is the Dhaka district, so its volunteers are assigned on that district,
  // while an application keeps the division of its address as its region.
  let district: { projectId: string; versionId: string };
  beforeAll(async () => {
    const made = await draftProject(h, await as(world.users.pm), {
      programId: world.a1.program,
      code: 'HSD',
      year: 2026,
      name: { bn: 'জেলার ঘর নির্মাণ', en: 'House construction in a district' },
      source: { kind: 'workflow', workflowKey: 'construction' },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const projectId = made.body.data.id as string;
    const form = await applicationProject(h, await as(world.users.monitoring), projectId, {
      workflow: 'construction',
    });
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), projectId, world.dhaka.district, world.users.rpmDhaka],
    );
    district = { projectId, versionId: form.versionId };
  });

  it('lists and gives the people assigned on the district to its houses', async () => {
    const on = { projectId: district.projectId, region: world.dhaka.district };
    const houses = [await house({ on: district }), await house({ on: district, gender: 'female' })];
    const paid = await worker({ on });
    const daee = await worker({ type: 'local_daee', gender: 'female', on });
    const rpm = await as(world.users.rpmDhaka);
    const list = await api()
      .get(`/api/v1/projects/${district.projectId}/house-worker-candidates`)
      .query({ houseId: houses })
      .set(bearer(rpm));
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const { paidVolunteers, daees } = list.body.data;
    expect(paidVolunteers).toEqual([expect.objectContaining({ userId: paid.userId, fits: 2 })]);
    expect(daees).toEqual([expect.objectContaining({ userId: daee.userId, fits: 2 })]);
    const res = await give(
      rpm,
      houses,
      { paidVolunteerUserId: paid.userId, daeeUserId: daee.userId },
      { projectId: district.projectId },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(results(res.body)).toEqual(['done', 'done']);
    for (const id of houses) expect(await stageOf(id)).toBe('worker_assigned');
  });
});

describe('the houses of a project for the office', () => {
  const houses = (s: Session, query = '', projectId = project) =>
    api().get(`/api/v1/projects/${projectId}/houses${query}`).set(bearer(s));
  const summary = (s: Session) =>
    api().get(`/api/v1/projects/${project}/houses/summary`).set(bearer(s));
  const ids = (body: { data: { id: string }[] }) => body.data.map((r) => r.id);

  it('lists the approved houses of the area with their people, by stage, missing person and volunteer', async () => {
    const [bare, half, full] = [await house(), await house(), await house()];
    const waiting = await house({ status: 'reviewed' });
    const rangpur = await house({ loc: world.rangpur });
    const paid = await worker();
    const daee = await worker({ type: 'local_daee' });
    const rpm = await as(world.users.rpmDhaka);
    await give(rpm, [half], { paidVolunteerUserId: paid.userId });
    await give(rpm, [full], { paidVolunteerUserId: paid.userId, daeeUserId: daee.userId });

    const all = await houses(rpm, '?limit=100&include=total');
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(ids(all.body)).toEqual(expect.arrayContaining([bare, half, full]));
    expect(ids(all.body)).not.toContain(waiting);
    expect(ids(all.body)).not.toContain(rangpur);
    expect(all.body.meta.total).toBe(all.body.data.length);
    expect(all.body.data.find((r: { id: string }) => r.id === full)).toMatchObject({
      stage: 'worker_assigned',
      paidVolunteer: { userId: paid.userId },
      daee: { userId: daee.userId },
      mayAssignWorkers: true,
    });

    const started = ids((await houses(rpm, '?limit=100&stage=worker_assigned')).body);
    expect(started).toContain(full);
    expect(started).not.toContain(half);
    const notStarted = ids((await houses(rpm, '?limit=100&stage=not_started')).body);
    expect(notStarted).toEqual(expect.arrayContaining([bare, half]));
    expect(notStarted).not.toContain(full);
    const lacking = ids((await houses(rpm, '?limit=100&missing=paid_volunteer')).body);
    expect(lacking).toContain(bare);
    expect(lacking).not.toContain(half);
    const mine = await houses(rpm, `?limit=100&paidVolunteerUserId=${paid.userId}`);
    expect(ids(mine.body).sort()).toEqual([half, full].sort());

    const counts = (await summary(rpm)).body.data;
    expect(counts.total).toBe(all.body.meta.total);
    expect(counts.notStarted).toBe(notStarted.length);
    expect(counts.ready).toBe(started.length);
    expect(counts.stages.map((s: { key: string }) => s.key)).toHaveLength(6);
    expect(counts.stages.at(-1).key).toBe('final_photo');
    expect(counts.paidVolunteers).toContainEqual({
      userId: paid.userId,
      name: expect.any(String),
    });
  });

  it('pages through the list without a gap', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const all = ids((await houses(rpm, '?limit=100')).body);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await houses(
        rpm,
        `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      seen.push(...ids(res.body));
      cursor = res.body.meta.nextCursor;
    } while (cursor);
    expect(seen).toEqual(all);
  });

  it('hides the list from a volunteer and a project of another kind (404)', async () => {
    expect((await houses(await as(world.users.general))).status).toBe(404);
    expect((await summary(await as(world.users.general))).status).toBe(404);
    const rpm = await as(world.users.rpmDhaka);
    expect((await houses(rpm, '', world.a1.id)).status).toBe(404);
  });
});

describe('what each person of a house reaches', () => {
  it('lets the paid volunteer write the progress of their own houses, and the দায়ী only raise issues', async () => {
    const nid = fakeNid();
    const [own, other] = [await house({ nid }), await house()];
    const paid = await worker();
    const daee = await worker({ type: 'local_daee' });
    await give(await as(world.users.rpmDhaka), [own], {
      paidVolunteerUserId: paid.userId,
      daeeUserId: daee.userId,
    });
    expect(await reaches(paid.userId, 'progress.update', own)).toBe(true);
    expect(await reaches(paid.userId, 'progress.update', other)).toBe(false);
    expect(await reaches(daee.userId, 'progress.update', own)).toBe(false);
    for (const who of [paid, daee]) {
      expect(await reaches(who.userId, 'issue.raise', own)).toBe(true);
      expect(await reaches(who.userId, 'issue.raise', other)).toBe(false);
      const read = await api()
        .get(`/api/v1/applications/${own}`)
        .set(bearer(await as(who.userId)));
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect(JSON.stringify(read.body)).not.toContain(nid);
      expect(read.body.data.availableActions ?? []).toEqual([]);
      expect(read.body.data.mayAssignWorkers).toBe(false);
    }

    // a person whose work on the project ended reaches none of the houses
    await h.db.query(
      `UPDATE project_volunteers SET ended_at = now() WHERE volunteer_id = $1 AND project_id = $2`,
      [paid.volunteerId, project],
    );
    expect(await reaches(paid.userId, 'progress.update', own)).toBe(false);
  });

  it('keeps the identity number out of every read of the people of the field and the Procurement Team', async () => {
    const nid = fakeNid();
    const own = await house({ nid });
    const paid = await worker();
    const daee = await worker({ type: 'local_daee' });
    await give(await as(world.users.rpmDhaka), [own], {
      paidVolunteerUserId: paid.userId,
      daeeUserId: daee.userId,
    });
    const procurement = await account(h.db, { kind: 'staff', role: 'procurement_team' });
    accounts.set(procurement.id, procurement);
    await h.db.query(
      `INSERT INTO project_staff (id, project_id, user_id, role_key, granted_by)
       VALUES ($1, $2, $3, 'procurement_team', $4)`,
      [randomUUID(), project, procurement.id, world.users.rpmDhaka],
    );
    const foreign = await applicationRow(h.db, {
      projectId: world.a1.id,
      versionId,
      loc: world.dhaka,
      status: 'implementation',
    });
    // a house whose answers the office may still edit
    const open = await house({ status: 'submitted' });
    for (const userId of [paid.userId, daee.userId, procurement.id]) {
      const s = await as(userId);
      for (const part of ['', '/timeline']) {
        const read = await api().get(`/api/v1/applications/${own}${part}`).set(bearer(s));
        expect(read.status, JSON.stringify(read.body)).toBe(200);
        expect(JSON.stringify(read.body)).not.toContain(nid);
        const other = await api().get(`/api/v1/applications/${foreign}${part}`).set(bearer(s));
        expect(other.status).toBe(404);
      }
      const edit = await api()
        .patch(`/api/v1/applications/${open}`)
        .set(bearer(s))
        .set('If-Match', await versionOf(open))
        .send({ answers: [] });
      expect([403, 404]).toContain(edit.status);
    }
  });

  it('shows the office both people and whether it may give them', async () => {
    const id = await house();
    const paid = await worker();
    const rpm = await as(world.users.rpmDhaka);
    await give(rpm, [id], { paidVolunteerUserId: paid.userId });
    const read = await api().get(`/api/v1/applications/${id}`).set(bearer(rpm));
    expect(read.body.data).toMatchObject({
      paidVolunteer: { userId: paid.userId },
      daee: null,
      mayAssignWorkers: true,
      mayAssignDaee: false,
    });
  });
});
