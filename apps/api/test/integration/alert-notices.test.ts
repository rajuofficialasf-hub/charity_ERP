import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALERT_KINDS, type AlertInput } from '../../src/services/alerts.js';
import { accessWorld, grantRole } from './support/access-fixtures.js';
import { type AuthHarness, authHarness } from './support/auth-app.js';
import * as f from './support/fixtures.js';

// Who is told when a monitoring alert opens (docs/architecture/NOTIFICATIONS.md, the alerts): the
// Monitoring Team, the Department Head and the Admins, the PM of the session's program and, for an
// alert that lies in an area, the RPMs of the session's areas around it. Budget use goes only to
// those of them who may see the session's budget.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
/** People beside the world's: the Finance Team, the PM of another program, an RPM of a district. */
let extra: { finance: string; otherPm: string; rpmDistrict: string };
let names: Map<string, string>;

const EVERYWHERE = ['admin', 'head', 'monitoring', 'pm'];

beforeAll(async () => {
  h = await authHarness();
  world = await accessWorld(h.db, {}, { atWork: true });
  const staff = async (role: string) => {
    const id = await f.user(h.db);
    await grantRole(h.db, id, role);
    return id;
  };
  extra = {
    finance: await staff('finance_team'),
    otherPm: await staff('program_manager'),
    rpmDistrict: await staff('regional_program_manager'),
  };
  await h.db.query('UPDATE programs SET pm_user_id = $1 WHERE id = $2', [
    extra.otherPm,
    world.b1.program,
  ]);
  // the second session of the program names a division and, inside it, a district of its own
  for (const [location, rpm] of [
    [world.dhaka.division, world.users.rpmDhaka],
    [world.dhaka.district, extra.rpmDistrict],
  ] as const)
    await h.db.query(
      `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), world.a2.id, location, rpm],
    );
  names = new Map(
    Object.entries({ ...world.users, ...extra }).map(([name, id]) => [id, name] as const),
  );
});

afterAll(async () => {
  await h.close();
});

const raise = (input: AlertInput) =>
  h.container.prisma.$transaction((tx) => h.container.alerts.raise(tx, input));

interface Alert {
  id: string;
  subject_type: string;
  subject_id: string;
  location_id: string | null;
}

async function alertsOf(kind: string, projectId: string): Promise<Alert[]> {
  const { rows } = await h.db.query<Alert>(
    `SELECT id, subject_type, subject_id, location_id FROM alerts
      WHERE kind = $1 AND project_id = $2 ORDER BY id`,
    [kind, projectId],
  );
  return rows;
}

/** The notices of one alert: who received one, by the name the test knows them by, and what it says. */
async function noticesOf(kind: string, alertId: string) {
  const { rows } = await h.db.query<{ user_id: string; params: Record<string, unknown> }>(
    `SELECT user_id, params FROM notifications WHERE template_key = $1 AND coalesce_key = $2`,
    [kind, `${kind}:${alertId}`],
  );
  return {
    told: rows.map((r) => names.get(r.user_id) ?? r.user_id).sort(),
    params: rows.map((r) => r.params),
  };
}

/** Raises an alert that must open and answers its notices. */
async function opened(input: AlertInput) {
  const before = new Set((await alertsOf(input.kind, input.projectId)).map((a) => a.id));
  expect(await raise(input)).toBe(true);
  const alert = (await alertsOf(input.kind, input.projectId)).find((a) => !before.has(a.id))!;
  return { alert, ...(await noticesOf(input.kind, alert.id)) };
}

const area = (id: string) => ({ subject: { type: 'area' as const, id }, locationId: id });

describe('the notice of an alert that lies in an area', () => {
  it('tells the Monitoring Team, the program’s PM and the RPM of that area, with the area and the figures', async () => {
    const { told, params } = await opened({
      kind: 'review_waiting',
      projectId: world.a1.id,
      ...area(world.dhaka.division),
      details: { count: 4, days: 7 },
    });
    expect(told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    expect(params[0]).toEqual({
      projectId: world.a1.id,
      project_name: { bn: 'প্রকল্প', en: 'Project' },
      region_name: { bn: 'বিভাগ', en: 'Division' },
      count: 4,
      days: 7,
    });
  });

  it('tells the RPM of the other area about the other area only', async () => {
    const { told } = await opened({
      kind: 'approval_waiting',
      projectId: world.a1.id,
      ...area(world.rangpur.division),
      details: { count: 2, days: 5 },
    });
    expect(told).toEqual([...EVERYWHERE, 'rpmRangpur']);
  });

  it('tells the RPM of an area around a narrower place, and of the narrower area the session names', async () => {
    const onDivisionOnly = await opened({
      kind: 'inactive_volunteers',
      projectId: world.a1.id,
      subject: { type: 'area', id: world.dhaka.district },
      locationId: world.dhaka.district,
      details: { count: 3, days: 14 },
    });
    expect(onDivisionOnly.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    const onBoth = await opened({
      kind: 'inactive_volunteers',
      projectId: world.a2.id,
      subject: { type: 'area', id: world.dhaka.union },
      locationId: world.dhaka.union,
      details: { count: 1, days: 14 },
    });
    expect(onBoth.told).toEqual([...EVERYWHERE, 'rpmDhaka', 'rpmDistrict']);
    // an alert on the division is not the district RPM's
    const above = await opened({
      kind: 'review_waiting',
      projectId: world.a2.id,
      ...area(world.dhaka.division),
      details: { count: 1, days: 7 },
    });
    expect(above.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
  });

  it('carries only the area and the count about a volunteer’s attempts, never a person', async () => {
    const volunteerId = randomUUID();
    const { told, params } = await opened({
      kind: 'identity_attempts',
      projectId: world.a1.id,
      subject: { type: 'volunteer', id: volunteerId },
      locationId: world.dhaka.division,
      details: { count: 3, beneficiaryIds: [randomUUID()], volunteerName: 'নমুনা নাম' },
    });
    expect(told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    for (const p of params) {
      expect(Object.keys(p).sort()).toEqual(['count', 'projectId', 'project_name', 'region_name']);
      expect(JSON.stringify(p)).not.toContain(volunteerId);
      expect(JSON.stringify(p)).not.toContain('নমুনা নাম');
    }
  });
});

describe('the notice of budget use', () => {
  it('tells the Monitoring Team and the PM only, though others see the budget', async () => {
    const { told, params } = await opened({
      kind: 'budget_use',
      projectId: world.a1.id,
      subject: { type: 'project', id: world.a1.id },
      details: { percent: 92 },
    });
    // an RPM and the Finance Team read the budget and are still not told
    expect(told).toEqual(EVERYWHERE);
    expect(params[0]).toMatchObject({ percent: 92, projectId: world.a1.id });
    expect(params[0]).not.toHaveProperty('region_name');
  });

  it('tells nobody whose sight of the session’s budget was taken away', async () => {
    const revoke = randomUUID();
    await h.db.query(
      `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
       VALUES ($1, $2, 'budget.view', 'revoke', 'PROJECT', $3, 'Test override', $4)`,
      [revoke, world.users.monitoring, world.a2.id, world.users.admin],
    );
    try {
      const { told } = await opened({
        kind: 'budget_use',
        projectId: world.a2.id,
        subject: { type: 'project', id: world.a2.id },
        details: { percent: 95 },
      });
      expect(told).toEqual(['admin', 'head', 'pm']);
    } finally {
      await h.db.query('DELETE FROM user_permissions WHERE id = $1', [revoke]);
    }
  });
});

describe('an alert opened again, by nobody, or for someone away', () => {
  it('tells nobody a second time while the first is open', async () => {
    const input: AlertInput = {
      kind: 'photos_missing',
      projectId: world.a1.id,
      subject: { type: 'volunteer', id: randomUUID() },
      locationId: world.rangpur.division,
      details: { count: 2 },
    };
    const first = await opened(input);
    expect(await raise({ ...input, details: { count: 5 } })).toBe(false);
    expect(await alertsOf('photos_missing', world.a1.id)).toHaveLength(1);
    expect((await noticesOf('photos_missing', first.alert.id)).told).toEqual(first.told);
  });

  it('is accepted with no actor, and an actor is never told of their own alert', async () => {
    const byNobody = await opened({
      kind: 'stock_difference',
      projectId: world.a1.id,
      subject: { type: 'volunteer', id: randomUUID() },
      locationId: world.dhaka.division,
    });
    expect(byNobody.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    const byThePm = await opened({
      kind: 'stock_unbalanced',
      projectId: world.a2.id,
      subject: { type: 'project', id: world.a2.id },
      details: { difference: 3 },
      actorId: world.users.pm,
    });
    expect(byThePm.told).toEqual(['admin', 'head', 'monitoring']);
  });

  it('tells no official who is blocked or no longer at work', async () => {
    await h.db.query(`UPDATE users SET state = 'blocked' WHERE id = $1`, [world.users.pm]);
    await h.db.query(`UPDATE users SET state = 'deactivated' WHERE id = $1`, [
      world.users.rpmRangpur,
    ]);
    try {
      const { told } = await opened({
        kind: 'review_waiting',
        projectId: world.a1.id,
        ...area(world.rangpur.division),
        details: { count: 1, days: 7 },
      });
      expect(told).toEqual(['admin', 'head', 'monitoring']);
    } finally {
      await h.db.query(`UPDATE users SET state = 'active' WHERE id = ANY($1::uuid[])`, [
        [world.users.pm, world.users.rpmRangpur],
      ]);
    }
  });

  it('refuses an alert whose notice would lack a figure, and writes nothing', async () => {
    await expect(
      raise({
        kind: 'approval_waiting',
        projectId: world.a2.id,
        ...area(world.dhaka.division),
        details: { count: 2 },
      }),
    ).rejects.toThrow(/days/);
    expect(await alertsOf('approval_waiting', world.a2.id)).toEqual([]);
  });
});

describe('the alerts of the distribution workflow', () => {
  // the place of an application is all the alert reads, so one without a person serves
  const DRAFT = { status: 'draft' };
  const shortage = (applicationId: string) =>
    h.container.prisma.$transaction((tx) =>
      h.container.alerts.raiseForApplication(
        tx,
        'stock_shortage',
        applicationId,
        world.users.general,
      ),
    );

  it('open a shortage once per area and tell the RPM of each', async () => {
    const inDhaka = { project: world.a1, loc: world.dhaka };
    const inRangpur = { project: world.a1, loc: world.rangpur };
    await shortage(await f.application(h.db, inDhaka, DRAFT));
    await shortage(await f.application(h.db, inDhaka, DRAFT));
    await shortage(await f.application(h.db, inRangpur, DRAFT));
    const alerts = await alertsOf('stock_shortage', world.a1.id);
    expect(alerts.map(({ id: _id, ...rest }) => rest)).toEqual([
      {
        subject_type: 'area',
        subject_id: world.dhaka.division,
        location_id: world.dhaka.division,
      },
      {
        subject_type: 'area',
        subject_id: world.rangpur.division,
        location_id: world.rangpur.division,
      },
    ]);
    const [dhaka, rangpur] = alerts;
    expect((await noticesOf('stock_shortage', dhaka!.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
    ]);
    const there = await noticesOf('stock_shortage', rangpur!.id);
    expect(there.told).toEqual([...EVERYWHERE, 'rpmRangpur']);
    expect(there.params[0]).toMatchObject({ region_name: { bn: 'বিভাগ', en: 'Division' } });
  });

  it('place a shortage in the narrowest area the session names around the application', async () => {
    await shortage(await f.application(h.db, { project: world.a2, loc: world.dhaka }, DRAFT));
    const [alert] = await alertsOf('stock_shortage', world.a2.id);
    expect(alert).toMatchObject({ subject_type: 'area', subject_id: world.dhaka.district });
    expect((await noticesOf('stock_shortage', alert!.id)).told).toEqual([
      ...EVERYWHERE,
      'rpmDhaka',
      'rpmDistrict',
    ]);
  });

  it('tell the area’s RPM of damaged goods, and only the Monitoring Team and the PM of a close', async () => {
    const damaged = await opened({
      kind: 'damaged_goods',
      projectId: world.a1.id,
      subject: { type: 'activity', id: randomUUID() },
      locationId: world.dhaka.division,
      details: { photosIn: false },
      actorId: world.users.general,
    });
    expect(damaged.told).toEqual([...EVERYWHERE, 'rpmDhaka']);
    const atClose = await opened({
      kind: 'distribution_without_photo',
      projectId: world.a1.id,
      subject: { type: 'project', id: world.a1.id },
      details: { applications: 2 },
      actorId: world.users.admin,
    });
    expect(atClose.told).toEqual(['head', 'monitoring', 'pm']);
  });
});

describe('an alert a workflow move names', () => {
  it('is refused for a kind that needs the figures of the scan, and writes nothing', async () => {
    const applicationId = await f.application(
      h.db,
      { project: world.b1, loc: world.dhaka },
      { status: 'draft' },
    );
    for (const kind of ['review_waiting', 'budget_use', 'no_such_kind'])
      await expect(
        h.container.prisma.$transaction((tx) =>
          h.container.alerts.raiseForApplication(tx, kind, applicationId, world.users.general),
        ),
      ).rejects.toThrow(/no workflow move raises/);
    expect(
      await h.db.query('SELECT 1 FROM alerts WHERE project_id = $1', [world.b1.id]),
    ).toMatchObject({ rowCount: 0 });
  });
});

describe('the kinds of alert', () => {
  it('are the four of the distribution workflow, the seven of the daily scan and the returned money still out', () => {
    expect([...ALERT_KINDS].sort()).toEqual([
      'approval_waiting',
      'budget_use',
      'damaged_goods',
      'distribution_without_photo',
      'identity_attempts',
      'inactive_volunteers',
      'photos_missing',
      'return_outstanding',
      'review_waiting',
      'stock_difference',
      'stock_shortage',
      'stock_unbalanced',
    ]);
  });
});
