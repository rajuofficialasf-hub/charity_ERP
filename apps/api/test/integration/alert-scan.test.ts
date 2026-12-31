import { createHash, randomUUID } from 'node:crypto';
import { SETTING_DEFAULTS } from '@css/shared/settings';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dhakaDate } from '../../src/core/dhaka-day.js';
import { AlertScanService } from '../../src/services/alert-scan.js';
import type { AlertInput, AlertsService } from '../../src/services/alerts.js';
import { accessWorld } from './support/access-fixtures.js';
import { type AuthHarness, authHarness } from './support/auth-app.js';
import * as f from './support/fixtures.js';

// The daily scan of the monitoring alerts (docs/BUSINESS_RULES.md, the alerts of the dashboard):
// each run opens the alerts that are missing, with their notice, brings the counts of the open
// ones up to date and closes those whose cause has ended. The clock of the harness is the time of
// a run, so every row is dated against it.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
/** The volunteers of the world by their volunteer id. */
let vol: { general: string; daee: string; rangpur: string };
let names: Map<string, string>;

const EVERYWHERE = ['admin', 'head', 'monitoring', 'pm'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Project = Awaited<ReturnType<typeof f.project>>;
type Place = Awaited<ReturnType<typeof f.locationTree>>;
type Who = keyof typeof vol;

beforeAll(async () => {
  h = await authHarness();
  world = await accessWorld(h.db, {}, { atWork: true });
  const volunteerOf = async (userId: string) =>
    (await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId]))
      .rows[0]!.id;
  vol = {
    general: await volunteerOf(world.users.general),
    daee: await volunteerOf(world.users.daee),
    rangpur: await volunteerOf(world.users.rangpurVolunteer),
  };
  names = new Map(Object.entries(world.users).map(([name, id]) => [id, name] as const));
});

afterAll(async () => {
  await h.close();
});

const before = (ms: number) => new Date(h.clock.now().getTime() - ms);
const daysAgo = (days: number) => before(days * DAY);
/** The Dhaka date so many days from today. */
const day = (offset: number) => dhakaDate(new Date(h.clock.now().getTime() + offset * DAY));
const scan = () => h.container.alertScan.run();
const userOf = (who: Who) => (who === 'rangpur' ? world.users.rangpurVolunteer : world.users[who]);
const placeOf = (who: Who) => (who === 'rangpur' ? world.rangpur : world.dhaka);

const area = (projectId: string, locationId: string, rpmUserId: string) =>
  h.db.query(
    'INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)',
    [randomUUID(), projectId, locationId, rpmUserId],
  );

/**
 * A session at work in the world's program that takes applications today; the two divisions are
 * its areas unless the test names its own.
 */
async function session(over: Record<string, unknown> = {}, ownAreas = false): Promise<Project> {
  const project = await f.project(h.db, {
    program_id: world.a1.program,
    status: 'active',
    apply_from: day(-60),
    apply_to: day(30),
    ...over,
  });
  if (!ownAreas) {
    await area(project.id, world.dhaka.division, world.users.rpmDhaka);
    await area(project.id, world.rangpur.division, world.users.rpmRangpur);
  }
  return project;
}

/** A session whose application window ended a month ago. */
const afterWindow = (over: Record<string, unknown> = {}) =>
  session({ apply_from: day(-90), apply_to: day(-30), ...over });

/** The volunteer on the session in their own division, the rules accepted now unless said. */
const assign = (projectId: string, who: Who, over: Record<string, unknown> = {}) =>
  f.insert(h.db, 'project_volunteers', {
    id: randomUUID(),
    project_id: projectId,
    volunteer_id: vol[who],
    region_location_id: placeOf(who).division,
    permission_set: 'application_distribution',
    assigned_by: world.users.rpmDhaka,
    consent_status: 'accepted',
    consent_at: h.clock.now(),
    created_at: h.clock.now(),
    ...over,
  });

async function application(project: Project, loc: Place, over: Record<string, unknown> = {}) {
  const beneficiaryId = await f.beneficiary(h.db, loc);
  return f.application(h.db, { project, loc }, { beneficiary_id: beneficiaryId, ...over });
}

const movement = (projectId: string, who: Who, kind: string, quantity: number, at: Date) =>
  f.insert(h.db, 'stock_movements', {
    id: randomUUID(),
    project_id: projectId,
    volunteer_id: vol[who],
    item: 'package',
    kind,
    quantity,
    created_at: at,
  });

/** A distribution row on an application of the volunteer, marked at the given time. */
async function row(
  project: Project,
  who: Who,
  at: Date,
  over: { outcome?: string; group?: string } = {},
): Promise<string> {
  const applicationId = await application(project, placeOf(who), {
    status: 'implementation',
    owner_volunteer_id: vol[who],
    submitted_at: daysAgo(50),
    approved_at: daysAgo(40),
  });
  const activityId = await f.insert(h.db, 'activities', {
    id: randomUUID(),
    project_id: project.id,
    application_id: applicationId,
    type: 'distribution',
    outcome: over.outcome ?? 'distributed',
    done_by: userOf(who),
    done_at: at,
  });
  await f.insert(h.db, 'distributions', {
    activity_id: activityId,
    group_activity_id: over.group ?? null,
  });
  return activityId;
}

/** A distribution photo on the server, linked to a row or to a day's group activity. */
async function photo(projectId: string, activityId: string): Promise<void> {
  const id = randomUUID();
  await f.insert(h.db, 'files', {
    id,
    bucket: 'photos',
    object_key: `distribution/${id}.jpg`,
    kind: 'distribution_proof',
    mime: 'image/jpeg',
    size_bytes: 10,
    sha256: createHash('sha256').update(id).digest('hex'),
    project_id: projectId,
    uploaded_by: world.users.general,
    source: 'camera',
    virus_scan: 'clean',
  });
  await f.insert(h.db, 'file_links', {
    id: randomUUID(),
    file_id: id,
    entity_type: 'activity',
    entity_id: activityId,
    slot: 'distribution_proof',
  });
}

const photoRule = (projectId: string, rule: string) =>
  h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'distribution', true, $3)`,
    [randomUUID(), projectId, JSON.stringify({ rule })],
  );

/** The alert thresholds of the settings page, the defaults but for what the test changes. */
const thresholds = (changed: Record<string, number>) =>
  h.db.query(
    `INSERT INTO settings (key, value) VALUES ('monitoring.thresholds', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify({ ...SETTING_DEFAULTS['monitoring.thresholds'], ...changed })],
  );

interface Alert {
  id: string;
  subject_type: string;
  subject_id: string;
  location_id: string | null;
  status: string;
  severity: string;
  details: Record<string, unknown>;
  resolved_at: Date | null;
  resolved_by: string | null;
  updated_at: Date;
}

async function alertsOf(projectId: string, kind: string): Promise<Alert[]> {
  const { rows } = await h.db.query<Alert>(
    `SELECT id, subject_type, subject_id, location_id, status, severity, details, resolved_at,
            resolved_by, updated_at
       FROM alerts WHERE project_id = $1 AND kind = $2 ORDER BY id`,
    [projectId, kind],
  );
  return rows;
}

const openOf = async (projectId: string, kind: string) =>
  (await alertsOf(projectId, kind)).filter((a) => a.status === 'open');

/** The one open alert of the kind on the session that lies in the place. */
async function openAt(projectId: string, kind: string, locationId: string | null): Promise<Alert> {
  const found = (await openOf(projectId, kind)).filter((a) => a.location_id === locationId);
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** The notices of an alert: who has one, by the name the test knows them by, and what they say. */
async function noticesOf(kind: string, alertId: string) {
  const { rows } = await h.db.query<{ user_id: string; params: Record<string, unknown> }>(
    'SELECT user_id, params FROM notifications WHERE template_key = $1 AND coalesce_key = $2',
    [kind, `${kind}:${alertId}`],
  );
  return {
    told: rows.map((r) => names.get(r.user_id) ?? r.user_id).sort(),
    params: rows.map((r) => r.params),
  };
}

/** Everything a run may write: the alerts as they stand and the number of notices. */
async function written() {
  const alerts = await h.db.query(
    'SELECT id, status, details, updated_at, resolved_at FROM alerts ORDER BY id',
  );
  const notices = await h.db.query('SELECT count(*)::int AS n FROM notifications');
  return { alerts: alerts.rows, notices: notices.rows[0].n as number };
}

describe('applications waiting for review', () => {
  let p: Project;
  beforeAll(async () => {
    p = await session();
  });

  it('opens nothing while no application waits longer than the threshold', async () => {
    await application(p, world.dhaka, { submitted_at: daysAgo(6) });
    await application(p, world.dhaka, { status: 'draft' });
    await scan();
    expect(await alertsOf(p.id, 'review_waiting')).toEqual([]);
  });

  it('opens one alert per area with its count and its place, and tells that area’s readers', async () => {
    await application(p, world.dhaka, { submitted_at: daysAgo(8) });
    await application(p, world.dhaka, { status: 'under_review', submitted_at: daysAgo(9) });
    await application(p, world.rangpur, { submitted_at: daysAgo(10) });
    // reviewed already, however long ago it was sent
    await application(p, world.dhaka, {
      status: 'reviewed',
      submitted_at: daysAgo(40),
      reviewed_at: h.clock.now(),
    });
    expect(await scan()).toEqual({ opened: 2, refreshed: 0, resolved: 0 });
    expect(await alertsOf(p.id, 'review_waiting')).toHaveLength(2);
    const dhaka = await openAt(p.id, 'review_waiting', world.dhaka.division);
    expect(dhaka).toMatchObject({
      subject_type: 'area',
      subject_id: world.dhaka.division,
      severity: 'warning',
    });
    expect(dhaka.details).toEqual({ count: 2, days: 7 });
    const rangpur = await openAt(p.id, 'review_waiting', world.rangpur.division);
    expect(rangpur.subject_id).toBe(world.rangpur.division);
    expect(rangpur.details).toEqual({ count: 1, days: 7 });
    const told = await noticesOf('review_waiting', dhaka.id);
    expect(told.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    expect(told.params[0]).toMatchObject({ count: 2, days: 7, projectId: p.id });
    expect((await noticesOf('review_waiting', rangpur.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmRangpur',
    ]);
  });

  it('brings the count up to date at the next run and tells nobody again', async () => {
    const opened = await openAt(p.id, 'review_waiting', world.dhaka.division);
    await application(p, world.dhaka, { submitted_at: daysAgo(20) });
    h.clock.advance(60_000);
    expect(await scan()).toEqual({ opened: 0, refreshed: 1, resolved: 0 });
    const now = await openAt(p.id, 'review_waiting', world.dhaka.division);
    expect(now.id).toBe(opened.id);
    expect(now.details).toEqual({ count: 3, days: 7 });
    expect(now.updated_at.getTime()).toBeGreaterThan(opened.updated_at.getTime());
    expect((await noticesOf('review_waiting', now.id)).told).toEqual([...EVERYWHERE, 'rpmDhaka']);
  });

  it('writes nothing and tells nobody when a second run finds the same', async () => {
    const stood = await written();
    h.clock.advance(60_000);
    expect(await scan()).toEqual({ opened: 0, refreshed: 0, resolved: 0 });
    expect(await written()).toEqual(stood);
  });

  it('uses a changed threshold at the next run', async () => {
    await thresholds({ reviewPendingDays: 5 });
    await scan();
    // the application sent six days ago waits too long now
    expect((await openAt(p.id, 'review_waiting', world.dhaka.division)).details).toEqual({
      count: 4,
      days: 5,
    });
    expect((await openAt(p.id, 'review_waiting', world.rangpur.division)).details).toEqual({
      count: 1,
      days: 5,
    });
    await thresholds({});
    await scan();
    expect((await openAt(p.id, 'review_waiting', world.dhaka.division)).details).toEqual({
      count: 3,
      days: 7,
    });
  });

  it('is closed by the system once nothing waits that long, and a new wait opens a new alert', async () => {
    const opened = await openAt(p.id, 'review_waiting', world.dhaka.division);
    await h.db.query(
      `UPDATE applications SET status = 'reviewed', reviewed_at = $2
        WHERE project_id = $1 AND region_location_id = $3
          AND status IN ('submitted', 'under_review')`,
      [p.id, h.clock.now(), world.dhaka.division],
    );
    h.clock.advance(60_000);
    expect(await scan()).toEqual({ opened: 0, refreshed: 0, resolved: 1 });
    const [closed] = (await alertsOf(p.id, 'review_waiting')).filter((a) => a.id === opened.id);
    expect(closed).toMatchObject({ status: 'resolved', resolved_by: null });
    expect(closed!.resolved_at).toEqual(h.clock.now());
    // Rangpur's wait goes on
    await openAt(p.id, 'review_waiting', world.rangpur.division);

    await application(p, world.dhaka, { submitted_at: daysAgo(8) });
    await scan();
    const again = await openAt(p.id, 'review_waiting', world.dhaka.division);
    expect(again.id).not.toBe(opened.id);
    expect(again.details).toEqual({ count: 1, days: 7 });
    expect((await noticesOf('review_waiting', again.id)).told).toEqual([...EVERYWHERE, 'rpmDhaka']);
  });

  it('counts an application in every area of the session around it, and in its division where the session names none', async () => {
    const q = await session({}, true);
    await area(q.id, world.dhaka.division, world.users.rpmDhaka);
    await area(q.id, world.dhaka.district, world.users.rpmRangpur);
    await application(q, world.dhaka, { submitted_at: daysAgo(8) });
    await application(q, world.rangpur, { submitted_at: daysAgo(8) });
    await scan();
    expect(await openOf(q.id, 'review_waiting')).toHaveLength(3);
    const division = await openAt(q.id, 'review_waiting', world.dhaka.division);
    expect(division.details).toEqual({ count: 1, days: 7 });
    expect((await noticesOf('review_waiting', division.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
    ]);
    const district = await openAt(q.id, 'review_waiting', world.dhaka.district);
    expect(district).toMatchObject({ subject_type: 'area', subject_id: world.dhaka.district });
    expect(district.details).toEqual({ count: 1, days: 7 });
    // the RPM of the district, and the RPM of the division around it
    expect((await noticesOf('review_waiting', district.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
      'rpmRangpur',
    ]);
    // no area of the session holds Rangpur: the alert lies in the division and no RPM is told
    const outside = await openAt(q.id, 'review_waiting', world.rangpur.division);
    expect(outside).toMatchObject({ subject_type: 'area', subject_id: world.rangpur.division });
    expect((await noticesOf('review_waiting', outside.id)).told).toEqual(EVERYWHERE);
  });
});

describe('applications waiting for approval', () => {
  it('counts the reviewed applications nobody decided for longer than its own threshold', async () => {
    const p = await session();
    const waiting = await application(p, world.dhaka, {
      status: 'reviewed',
      submitted_at: daysAgo(30),
      reviewed_at: daysAgo(6),
    });
    await application(p, world.dhaka, {
      status: 'reviewed',
      submitted_at: daysAgo(30),
      reviewed_at: daysAgo(4),
    });
    await application(p, world.dhaka, {
      status: 'approved',
      submitted_at: daysAgo(30),
      reviewed_at: daysAgo(20),
      approved_at: daysAgo(1),
    });
    await scan();
    const alert = await openAt(p.id, 'approval_waiting', world.dhaka.division);
    expect(alert).toMatchObject({ subject_type: 'area', severity: 'warning' });
    expect(alert.details).toEqual({ count: 1, days: 5 });
    expect(await alertsOf(p.id, 'review_waiting')).toEqual([]);

    await h.db.query(
      `UPDATE applications SET status = 'approved', approved_at = $2 WHERE id = $1`,
      [waiting, h.clock.now()],
    );
    await scan();
    expect(await openOf(p.id, 'approval_waiting')).toEqual([]);
  });
});

describe('inactive volunteers', () => {
  let p: Project;
  let lastOfDaee: string;

  it('counts a volunteer with accepted rules who brought no application for the threshold’s days while the session takes them', async () => {
    p = await session();
    await assign(p.id, 'general', { consent_at: daysAgo(15), created_at: daysAgo(16) });
    // long on the session, and at work three days ago
    await assign(p.id, 'daee', { consent_at: daysAgo(40), created_at: daysAgo(40) });
    lastOfDaee = await application(p, world.dhaka, {
      status: 'draft',
      owner_volunteer_id: vol.daee,
      created_at: daysAgo(3),
    });
    // on the session for five days
    await assign(p.id, 'rangpur', { consent_at: daysAgo(5), created_at: daysAgo(5) });
    await scan();
    expect(await openOf(p.id, 'inactive_volunteers')).toHaveLength(1);
    const alert = await openAt(p.id, 'inactive_volunteers', world.dhaka.division);
    expect(alert).toMatchObject({
      subject_type: 'area',
      subject_id: world.dhaka.division,
      severity: 'info',
    });
    expect(alert.details).toEqual({ count: 1, days: 14 });
    expect((await noticesOf('inactive_volunteers', alert.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
    ]);
  });

  it('counts the days since the volunteer’s last application', async () => {
    await h.db.query('UPDATE applications SET created_at = $2 WHERE id = $1', [
      lastOfDaee,
      daysAgo(15),
    ]);
    await scan();
    expect((await openAt(p.id, 'inactive_volunteers', world.dhaka.division)).details).toEqual({
      count: 2,
      days: 14,
    });
  });

  it('counts nobody between the end of the application window and the first receipt, and closes the alert', async () => {
    await h.db.query('UPDATE projects SET apply_to = $2 WHERE id = $1', [p.id, day(-1)]);
    await scan();
    expect(await openOf(p.id, 'inactive_volunteers')).toEqual([]);
    expect(await alertsOf(p.id, 'inactive_volunteers')).toHaveLength(1);
  });

  it('counts nobody who cannot bring an application: rules not accepted, the limit reached, a blocked account, a window that young', async () => {
    const long = { consent_at: daysAgo(30), created_at: daysAgo(30) };
    const pending = await session();
    await assign(pending.id, 'general', { ...long, consent_status: 'pending', consent_at: null });
    const full = await session({ per_volunteer_limit: 1 });
    await assign(full.id, 'general', long);
    await application(full, world.dhaka, {
      owner_volunteer_id: vol.general,
      created_at: daysAgo(20),
      submitted_at: h.clock.now(),
    });
    const blocked = await session();
    const blockedUser = await f.user(h.db, {
      kind: 'volunteer',
      email: null,
      mobile: f.fakeMobile(),
      state: 'blocked',
    });
    await f.insert(h.db, 'project_volunteers', {
      id: randomUUID(),
      project_id: blocked.id,
      volunteer_id: await f.volunteer(h.db, world.dhaka, blockedUser),
      region_location_id: world.dhaka.division,
      permission_set: 'application_distribution',
      assigned_by: world.users.rpmDhaka,
      consent_status: 'accepted',
      ...long,
    });
    const young = await session({ apply_from: day(-3) });
    await assign(young.id, 'general', long);
    const ended = await session();
    await assign(ended.id, 'general', { ...long, ended_at: daysAgo(2) });
    await scan();
    for (const s of [pending, full, blocked, young, ended])
      expect(await alertsOf(s.id, 'inactive_volunteers')).toEqual([]);
  });

  it('counts a volunteer who holds packages and recorded no distribution row for that long, after the window too', async () => {
    const q = await afterWindow();
    for (const who of ['general', 'daee', 'rangpur'] as const)
      await assign(q.id, who, { consent_at: daysAgo(80), created_at: daysAgo(80) });
    // ten packages received fifteen days ago and no row since
    await movement(q.id, 'general', 'received', 10, daysAgo(15));
    // the same, with a row two days ago
    await movement(q.id, 'daee', 'received', 10, daysAgo(15));
    await row(q, 'daee', daysAgo(2), { outcome: 'absent' });
    // everything received was given out long ago: nothing is in hand
    await movement(q.id, 'rangpur', 'received', 2, daysAgo(20));
    await movement(q.id, 'rangpur', 'distributed', 2, daysAgo(18));
    await scan();
    expect(await openOf(q.id, 'inactive_volunteers')).toHaveLength(1);
    expect((await openAt(q.id, 'inactive_volunteers', world.dhaka.division)).details).toEqual({
      count: 1,
      days: 14,
    });

    await row(q, 'general', h.clock.now(), { outcome: 'absent' });
    await scan();
    expect(await openOf(q.id, 'inactive_volunteers')).toEqual([]);
  });
});

describe('distributions without their photos', () => {
  let p: Project;
  let first: string;
  let second: string;

  it('opens one alert for a volunteer whose rows a day old lack the photo their rule asks, with their count', async () => {
    p = await afterWindow();
    await photoRule(p.id, 'individual');
    await assign(p.id, 'general');
    await assign(p.id, 'rangpur');
    first = await row(p, 'general', before(25 * HOUR));
    second = await row(p, 'general', before(30 * HOUR));
    // inside the day of grace
    await row(p, 'general', before(23 * HOUR));
    // its photo is in
    await photo(p.id, await row(p, 'general', before(40 * HOUR)));
    // a row that hands nothing over asks no photo
    await row(p, 'general', before(50 * HOUR), { outcome: 'absent' });
    await photo(p.id, await row(p, 'rangpur', before(50 * HOUR)));
    await scan();
    const alerts = await openOf(p.id, 'photos_missing');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      subject_type: 'volunteer',
      subject_id: vol.general,
      location_id: world.dhaka.division,
      severity: 'warning',
    });
    expect(alerts[0]!.details).toEqual({ count: 2 });
    const told = await noticesOf('photos_missing', alerts[0]!.id);
    expect(told.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    expect(Object.keys(told.params[0]!).sort()).toEqual([
      'count',
      'projectId',
      'project_name',
      'region_name',
    ]);
  });

  it('uses the hours of grace of the settings', async () => {
    await thresholds({ photoGraceHours: 20 });
    await scan();
    expect((await openOf(p.id, 'photos_missing'))[0]!.details).toEqual({ count: 3 });
    await thresholds({});
    await scan();
    expect((await openOf(p.id, 'photos_missing'))[0]!.details).toEqual({ count: 2 });
  });

  it('lies in the volunteer’s new area once the assignment moves there, and tells nobody again', async () => {
    const [opened] = await openOf(p.id, 'photos_missing');
    await h.db.query(
      'UPDATE project_volunteers SET region_location_id = $1 WHERE project_id = $2 AND volunteer_id = $3',
      [world.rangpur.division, p.id, vol.general],
    );
    await scan();
    const moved = await openOf(p.id, 'photos_missing');
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ id: opened!.id, location_id: world.rangpur.division });
    expect(moved[0]!.details).toEqual({ count: 2 });
    expect((await noticesOf('photos_missing', opened!.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
    ]);
    const stood = await written();
    await scan();
    expect(await written()).toEqual(stood);
  });

  it('follows the count as the photos arrive, and is closed with the last', async () => {
    await photo(p.id, first);
    await scan();
    expect((await openOf(p.id, 'photos_missing'))[0]!.details).toEqual({ count: 1 });
    await photo(p.id, second);
    await scan();
    expect(await openOf(p.id, 'photos_missing')).toEqual([]);
  });

  it('asks the day’s group photo where that is the rule', async () => {
    const q = await afterWindow();
    await photoRule(q.id, 'group');
    await assign(q.id, 'general');
    const at = before(30 * HOUR);
    const group = await f.insert(h.db, 'activities', {
      id: randomUUID(),
      project_id: q.id,
      type: 'distribution',
      done_by: world.users.general,
      done_at: at,
    });
    await row(q, 'general', at, { group });
    await row(q, 'general', at, { group });
    await scan();
    expect((await openOf(q.id, 'photos_missing')).map((a) => a.details)).toEqual([{ count: 2 }]);
    await photo(q.id, group);
    await scan();
    expect(await openOf(q.id, 'photos_missing')).toEqual([]);
  });
});

describe('a stock account that does not balance', () => {
  it('opens for a volunteer whose remaining figure leaves a difference, never before the figure is given, and closes once it balances', async () => {
    const p = await afterWindow();
    for (const who of ['general', 'rangpur'] as const) {
      await assign(p.id, who);
      await movement(p.id, who, 'sent', 10, daysAgo(5));
      await movement(p.id, who, 'received', 10, daysAgo(4));
      await movement(p.id, who, 'distributed', 6, daysAgo(3));
    }
    await scan();
    expect(await alertsOf(p.id, 'stock_difference')).toEqual([]);

    // the Dhaka volunteer says three are left; four are
    await f.insert(h.db, 'stock_remainders', {
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: vol.general,
      quantity: 3,
      note: 'ঘরে আছে',
      reported_by: world.users.general,
      reported_at: h.clock.now(),
    });
    await scan();
    const alerts = await openOf(p.id, 'stock_difference');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      subject_type: 'volunteer',
      subject_id: vol.general,
      location_id: world.dhaka.division,
      severity: 'warning',
    });
    expect(alerts[0]!.details).toEqual({ difference: 1 });
    expect((await noticesOf('stock_difference', alerts[0]!.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
    ]);

    await h.db.query(
      'UPDATE stock_remainders SET quantity = 4 WHERE project_id = $1 AND volunteer_id = $2',
      [p.id, vol.general],
    );
    await scan();
    expect(await openOf(p.id, 'stock_difference')).toEqual([]);
  });
});

describe('repeated attempts on a known identity', () => {
  let p: Project;
  let people: string[];

  const attempt = (who: Who, beneficiaryId: string, at: Date = h.clock.now()) =>
    f.insert(h.db, 'identity_attempts', {
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: vol[who],
      actor_user_id: userOf(who),
      beneficiary_id: beneficiaryId,
      kind: 'refused',
      created_at: at,
    });

  beforeAll(async () => {
    p = await session();
    await assign(p.id, 'general');
    await assign(p.id, 'daee');
    people = [];
    for (let i = 0; i < 3; i += 1) people.push(await f.beneficiary(h.db, world.dhaka));
  });

  it('opens nothing at two volunteers with two attempts each', async () => {
    for (const who of ['general', 'daee'] as const) {
      await attempt(who, people[0]!);
      await attempt(who, people[1]!);
    }
    await scan();
    expect(await alertsOf(p.id, 'identity_attempts')).toEqual([]);
  });

  it('opens for the volunteer who reaches the third, with the count and the profiles, and names no person in its notice', async () => {
    await attempt('general', people[0]!);
    await scan();
    const alerts = await openOf(p.id, 'identity_attempts');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      subject_type: 'volunteer',
      subject_id: vol.general,
      location_id: world.dhaka.division,
      severity: 'warning',
    });
    expect(alerts[0]!.details).toEqual({
      count: 3,
      beneficiaryIds: [people[0], people[1]].sort(),
    });
    const told = await noticesOf('identity_attempts', alerts[0]!.id);
    expect(told.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    expect(Object.keys(told.params[0]!).sort()).toEqual([
      'count',
      'projectId',
      'project_name',
      'region_name',
    ]);
  });

  it('follows the count and the profiles of a further attempt', async () => {
    await attempt('general', people[2]!);
    await scan();
    expect((await openOf(p.id, 'identity_attempts'))[0]!.details).toEqual({
      count: 4,
      beneficiaryIds: [...people].sort(),
    });
  });

  it('counts only the attempts after a close by hand', async () => {
    const [open] = await openOf(p.id, 'identity_attempts');
    h.clock.advance(60_000);
    await h.db.query(
      `UPDATE alerts SET status = 'resolved', resolved_at = $2, resolved_by = $3,
              resolution_note = 'স্বেচ্ছাসেবকের সাথে কথা হয়েছে', updated_at = $2
        WHERE id = $1`,
      [open!.id, h.clock.now(), world.users.head],
    );
    h.clock.advance(60_000);
    await scan();
    expect(await openOf(p.id, 'identity_attempts')).toEqual([]);

    await attempt('general', people[0]!);
    await attempt('general', people[0]!);
    await scan();
    expect(await openOf(p.id, 'identity_attempts')).toEqual([]);

    await attempt('general', people[1]!);
    await scan();
    const again = await openOf(p.id, 'identity_attempts');
    expect(again).toHaveLength(1);
    expect(again[0]!.id).not.toBe(open!.id);
    expect(again[0]!.details).toEqual({
      count: 3,
      beneficiaryIds: [people[0], people[1]].sort(),
    });
  });

  it('stays open when its session stops work: only a person closes it', async () => {
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [p.id]);
    await scan();
    expect(await openOf(p.id, 'identity_attempts')).toHaveLength(1);
  });
});

describe('budget use', () => {
  const spend = (projectId: string, amount: string) =>
    f.insert(h.db, 'budget_ledger', {
      id: randomUUID(),
      project_id: projectId,
      bucket: 'spent',
      amount,
      reference_type: 'payment',
      reference_id: randomUUID(),
    });

  it('opens for the session once the money used is above the percentage of the plan, with the percentage and no amount', async () => {
    const p = await session({ cost_per_beneficiary: 100, target_beneficiaries: 10 });
    await spend(p.id, '900.00');
    await scan();
    // at the percentage, not above it
    expect(await alertsOf(p.id, 'budget_use')).toEqual([]);

    await spend(p.id, '15.50');
    await scan();
    const alert = await openAt(p.id, 'budget_use', null);
    expect(alert).toMatchObject({
      subject_type: 'project',
      subject_id: p.id,
      severity: 'warning',
    });
    expect(alert.details).toEqual({ percent: 91 });
    const told = await noticesOf('budget_use', alert.id);
    expect(told.told).toEqual(EVERYWHERE);
    expect(told.params[0]).toEqual({
      percent: 91,
      projectId: p.id,
      project_name: { bn: 'প্রকল্প', en: 'Project' },
    });

    // the plan grows: the same money is half of it
    await h.db.query('UPDATE projects SET target_beneficiaries = 20 WHERE id = $1', [p.id]);
    await scan();
    expect(await openOf(p.id, 'budget_use')).toEqual([]);
  });

  it('counts the actual expense of a safe water session, and never its advance', async () => {
    const workflow = await f.insert(h.db, 'workflow_definitions', {
      id: randomUUID(),
      key: 'advance_voucher',
      version: 900,
      title_bn: 'ধাপ',
      title_en: 'Flow',
      // the template names the actual expense as the money its sessions have used
      definition: '{"money": {"used": "actual_expense"}}',
    });
    const p = await session({
      cost_per_beneficiary: 100,
      target_beneficiaries: 10,
      workflow_definition_id: workflow,
    });
    const book = (bucket: string, amount: string) =>
      f.insert(h.db, 'budget_ledger', {
        id: randomUUID(),
        project_id: p.id,
        bucket,
        amount,
        reference_type: 'payment',
        reference_id: randomUUID(),
      });
    // the whole plan sent ahead is not yet used
    await book('advance', '1000.00');
    await scan();
    expect(await alertsOf(p.id, 'budget_use')).toEqual([]);

    await book('actual_expense', '950.00');
    await scan();
    expect((await openAt(p.id, 'budget_use', null)).details).toEqual({ percent: 95 });
  });

  it('opens for no session without a planned budget', async () => {
    const p = await session();
    await spend(p.id, '500.00');
    await scan();
    expect(await alertsOf(p.id, 'budget_use')).toEqual([]);
  });
});

describe('a session that is not at work', () => {
  it('raises nothing while it is a draft, closed or cancelled', async () => {
    for (const status of ['draft', 'closed', 'cancelled']) {
      const p = await session({
        status,
        cost_per_beneficiary: 100,
        target_beneficiaries: 1,
      });
      await application(p, world.dhaka, { submitted_at: daysAgo(30) });
      await f.insert(h.db, 'budget_ledger', {
        id: randomUUID(),
        project_id: p.id,
        bucket: 'spent',
        amount: '100.00',
        reference_type: 'payment',
        reference_id: randomUUID(),
      });
      await scan();
      const { rows } = await h.db.query('SELECT kind FROM alerts WHERE project_id = $1', [p.id]);
      expect(rows, status).toEqual([]);
    }
  });

  it('has the alerts the system closes closed once it stops work', async () => {
    const p = await session();
    await application(p, world.dhaka, { submitted_at: daysAgo(30) });
    await scan();
    await openAt(p.id, 'review_waiting', world.dhaka.division);
    await h.db.query(`UPDATE projects SET status = 'closed' WHERE id = $1`, [p.id]);
    await scan();
    expect(await openOf(p.id, 'review_waiting')).toEqual([]);
    expect(await alertsOf(p.id, 'review_waiting')).toHaveLength(1);
  });
});

describe('a run in which one alert cannot be raised', () => {
  it('raises the others and fails, so the job is tried again and raises what is missing', async () => {
    const p = await session();
    await application(p, world.dhaka, { submitted_at: daysAgo(30) });
    await application(p, world.rangpur, { submitted_at: daysAgo(30) });
    const real = h.container.alerts;
    const failing: AlertsService = Object.assign(Object.create(real) as AlertsService, {
      raise: (tx: Parameters<AlertsService['raise']>[0], input: AlertInput) =>
        input.projectId === p.id && input.locationId === world.rangpur.division
          ? Promise.reject(new Error('no notice'))
          : real.raise(tx, input),
    });
    const service = new AlertScanService(
      h.container.prisma,
      h.clock,
      h.container.settings,
      failing,
      pino({ level: 'silent' }),
    );
    await expect(service.run()).rejects.toThrow('alert scan: 1 failed');
    await openAt(p.id, 'review_waiting', world.dhaka.division);
    expect(
      (await openOf(p.id, 'review_waiting')).filter(
        (a) => a.location_id === world.rangpur.division,
      ),
    ).toEqual([]);

    await scan();
    await openAt(p.id, 'review_waiting', world.rangpur.division);
  });
});
