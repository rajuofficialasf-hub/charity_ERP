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
import { notificationsOf } from './support/notifications.js';
import * as f from './support/fixtures.js';

// Today's distribution, row by row: each outcome, who may record it, and the death or relocation
// a volunteer reports and an official decides.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

const PACKAGE = [
  { code: 'rice', label: { bn: 'চাল', en: 'Rice' } },
  { code: 'oil', label: { bn: 'তেল', en: 'Oil' } },
];
const DAY = '2026-11-20';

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
  await h.db.query('UPDATE projects SET cost_per_beneficiary = 900 WHERE id = $1', [world.a1.id]);
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, $3)`,
    [randomUUID(), world.a1.id, JSON.stringify({ package_items: PACKAGE })],
  );
  // the program's other project distributes too; a reported death on it reaches the same person
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, $3)`,
    [randomUUID(), world.a2.id, JSON.stringify({ package_items: PACKAGE })],
  );
  // the Dhaka volunteer has confirmed a dispatch on the project; the Rangpur volunteer has none
  await h.db.query(
    `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address,
       dispatched_by, received_quantity, received_on, planned_on, received_by, received_at)
     VALUES ($1, $2, $3, 40, '2026-11-10', $4, $5, 40, '2026-11-11', '2026-11-20', $6, now())`,
    [
      randomUUID(),
      world.a1.id,
      await volunteerOf(world.users.general),
      JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' }),
      world.users.rpmDhaka,
      world.users.general,
    ],
  );
  // the receipt put the forty packages in the volunteer's hands
  await h.db.query(
    `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
     VALUES ($1, $2, $3, 'package', 'received', 40)`,
    [randomUUID(), world.a1.id, await volunteerOf(world.users.general)],
  );
});
afterAll(async () => h.close());

async function volunteerOf(userId: string) {
  return (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId])
  ).rows[0]!.id;
}

/** An approved application of the volunteer, waiting for its package. */
async function waiting(volunteerUserId = world.users.general, loc = world.dhaka) {
  const beneficiaryId = (await f.beneficiary(h.db, loc)) as string;
  const id = (await f.application(
    h.db,
    { project: world.a1, loc },
    {
      beneficiary_id: beneficiaryId,
      owner_volunteer_id: await volunteerOf(volunteerUserId),
      created_by_user_id: volunteerUserId,
      status: 'implementation',
      approved_at: new Date('2026-11-05T06:00:00Z'),
    },
  )) as string;
  return { id, beneficiaryId };
}

const record = (s: Session, applicationId: string, body: Record<string, unknown>) =>
  api()
    .put(`/api/v1/applications/${applicationId}/distribution`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), on: DAY, photoCount: 0, ...body });
const decide = (
  s: Session,
  applicationId: string,
  decision: string,
  reason = 'ফোনে খোঁজ নিয়েছি',
) => {
  // each decision a moment after the last, as on a real clock
  h.clock.advance(1000);
  return api()
    .post(`/api/v1/applications/${applicationId}/distribution/status-report/${decision}`)
    .set(bearer(s))
    .send({ reason });
};

async function applicationRow(id: string) {
  return (
    await h.db.query<{ status: string; stage: string | null; outcome: string | null }>(
      'SELECT status, stage, outcome FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0]!;
}
async function movementsOf(applicationId: string) {
  const { rows } = await h.db.query<{ kind: string; quantity: number; reason: string | null }>(
    `SELECT m.kind, m.quantity, m.reason FROM stock_movements m
       JOIN activities a ON a.id = m.activity_id
      WHERE a.application_id = $1 ORDER BY m.created_at`,
    [applicationId],
  );
  return rows;
}
async function ledgerOf(applicationId: string) {
  return (
    await h.db.query('SELECT id FROM budget_ledger WHERE application_id = $1', [applicationId])
  ).rows;
}
async function auditsOf(applicationId: string) {
  return (
    await h.db.query<{
      action: string;
      actor_user_id: string;
      on_behalf_of_user_id: string | null;
      new: Record<string, unknown>;
    }>(
      `SELECT action, actor_user_id, on_behalf_of_user_id, new FROM audit_log
        WHERE entity_type = 'application' AND entity_id = $1 ORDER BY created_at`,
      [applicationId],
    )
  ).rows;
}
/** The people told of the report on an application, sorted. */
async function toldOf(applicationId: string) {
  return (await notificationsOf(h.db, 'distribution_report'))
    .filter((n) => n.params.applicationId === applicationId)
    .map((n) => n.user_id)
    .sort();
}
async function alertsOf(kind: string) {
  return (
    await h.db.query<{
      subject_type: string;
      subject_id: string;
      location_id: string | null;
      details: Record<string, unknown>;
    }>(
      `SELECT subject_type, subject_id, location_id, details FROM alerts
        WHERE kind = $1 AND project_id = $2`,
      [kind, world.a1.id],
    )
  ).rows;
}

describe('a distributed row', () => {
  it('writes the activity and the movement, moves the stage, posts no cost, and replays once', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const clientUuid = randomUUID();
    const res = await record(volunteer, app.id, { clientUuid, outcome: 'distributed' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      applicationId: app.id,
      outcome: 'distributed',
      on: DAY,
      application: { status: 'implementation', stage: 'distributed', outcome: 'distributed' },
    });
    expect(await applicationRow(app.id)).toEqual({
      status: 'implementation',
      stage: 'distributed',
      outcome: 'distributed',
    });
    expect(await movementsOf(app.id)).toEqual([{ kind: 'distributed', quantity: 1, reason: null }]);
    // the cost reaches the budget when the photos arrive, never when the row is written
    expect(await ledgerOf(app.id)).toEqual([]);
    const activity = await h.db.query<{ type: string; outcome: string; done_on: Date }>(
      `SELECT type, outcome, to_char(done_on, 'YYYY-MM-DD') AS done_on FROM activities WHERE id = $1`,
      [res.body.data.id],
    );
    expect(activity.rows[0]).toEqual({
      type: 'distribution',
      outcome: 'distributed',
      done_on: DAY,
    });
    expect((await auditsOf(app.id)).map((a) => a.action)).toEqual(['stage.distributed']);

    // the same row again answers the first result and writes nothing more
    const replay = await record(volunteer, app.id, { clientUuid, outcome: 'distributed' });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(res.body.data.id);
    expect(await movementsOf(app.id)).toHaveLength(1);
    expect(await auditsOf(app.id)).toHaveLength(1);

    // a package given is given once
    const again = await record(volunteer, app.id, { outcome: 'distributed' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('distribution.not_waiting');
  });

  it('is refused without a received dispatch of the volunteer on the project', async () => {
    const volunteer = await as(world.users.rangpurVolunteer);
    const app = await waiting(world.users.rangpurVolunteer, world.rangpur);
    const res = await record(volunteer, app.id, { outcome: 'distributed' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('workflow.guard.receipt_confirmed');
    expect(await movementsOf(app.id)).toEqual([]);
    // an outcome that hands nothing over needs no packages
    const absent = await record(volunteer, app.id, { outcome: 'absent', reason: 'বাড়িতে নেই' });
    expect(absent.status).toBe(200);
  });

  it('is refused on a day still to come and on an application not waiting for its package', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const future = await record(volunteer, app.id, { outcome: 'distributed', on: '2099-01-01' });
    expect(future.status).toBe(422);
    const approved = await waiting();
    await h.db.query(`UPDATE applications SET status = 'reviewed' WHERE id = $1`, [approved.id]);
    const notYet = await record(volunteer, approved.id, { outcome: 'distributed' });
    expect(notYet.status).toBe(409);
    expect(notYet.body.error.code).toBe('distribution.not_waiting');
  });

  it('is refused, whatever the outcome, on a project that sends no packages', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    await h.db.query(
      `UPDATE project_components SET enabled = false WHERE project_id = $1 AND component_key = 'dispatch_receive'`,
      [world.a1.id],
    );
    try {
      for (const body of [
        { outcome: 'absent', reason: 'বাড়িতে ছিলেন না' },
        { outcome: 'later', laterDate: '2026-11-25' },
        { outcome: 'deceased_relocated', status: 'deceased', reason: 'মারা গেছেন' },
      ]) {
        const res = await record(volunteer, app.id, body);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('stock.not_dispatching');
      }
      const rows = await h.db.query(
        `SELECT count(*)::int AS n FROM activities WHERE application_id = $1 AND type = 'distribution'`,
        [app.id],
      );
      expect(rows.rows[0].n).toBe(0);
    } finally {
      await h.db.query(
        `UPDATE project_components SET enabled = true WHERE project_id = $1 AND component_key = 'dispatch_receive'`,
        [world.a1.id],
      );
    }
  });
});

describe('the edge outcomes', () => {
  it('records absent with its reason and moves nothing', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const noReason = await record(volunteer, app.id, { outcome: 'absent' });
    expect(noReason.status).toBe(422);
    const res = await record(volunteer, app.id, { outcome: 'absent', reason: 'বাড়িতে ছিলেন না' });
    expect(res.status).toBe(200);
    expect(await applicationRow(app.id)).toEqual({
      status: 'implementation',
      stage: null,
      outcome: 'absent',
    });
    expect(await movementsOf(app.id)).toEqual([]);
    expect((await auditsOf(app.id)).map((a) => a.action)).toEqual(['outcome.absent']);
  });

  it('keeps the stage for later and gives the package later on the same application', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const later = await record(volunteer, app.id, { outcome: 'later', laterDate: '2026-11-25' });
    expect(later.status).toBe(200);
    expect(later.body.data.laterDate).toBe('2026-11-25');
    expect(await applicationRow(app.id)).toMatchObject({ stage: null, outcome: 'later' });
    expect(await movementsOf(app.id)).toEqual([]);
    const given = await record(volunteer, app.id, { outcome: 'distributed', on: '2026-11-25' });
    expect(given.status).toBe(200);
    expect(await applicationRow(app.id)).toMatchObject({
      stage: 'distributed',
      outcome: 'distributed',
    });
    expect(await movementsOf(app.id)).toHaveLength(1);
  });

  it('ticks the items of a partial package, counts it once, and completes it later', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const noItems = await record(volunteer, app.id, { outcome: 'partial' });
    expect(noItems.status).toBe(422);
    const foreign = await record(volunteer, app.id, {
      outcome: 'partial',
      items: [
        { code: 'rice', received: true },
        { code: 'sugar', received: false },
      ],
    });
    expect(foreign.status).toBe(422);
    expect(foreign.body.error.details).toEqual([
      expect.objectContaining({ path: 'items', code: 'validation.package_items_mismatch' }),
    ]);
    const partial = await record(volunteer, app.id, {
      outcome: 'partial',
      items: [
        { code: 'rice', received: true },
        { code: 'oil', received: false },
      ],
    });
    expect(partial.status).toBe(200);
    expect(partial.body.data.items).toEqual([
      { code: 'rice', received: true },
      { code: 'oil', received: false },
    ]);
    expect(await applicationRow(app.id)).toMatchObject({
      stage: 'distributed',
      outcome: 'partial',
    });
    expect(await movementsOf(app.id)).toEqual([{ kind: 'distributed', quantity: 1, reason: null }]);
    // the rest of the package completes the application and counts nothing more
    const rest = await record(volunteer, app.id, { outcome: 'distributed', on: '2026-11-22' });
    expect(rest.status).toBe(200);
    expect(await applicationRow(app.id)).toMatchObject({
      stage: 'distributed',
      outcome: 'distributed',
    });
    expect(await movementsOf(app.id)).toHaveLength(1);
    expect((await auditsOf(app.id)).map((a) => a.action)).toEqual([
      'stage.distributed',
      'outcome.distributed',
    ]);
  });

  it('sends a shortage back to the waitlist and raises one alert for the area', async () => {
    const volunteer = await as(world.users.general);
    const first = await waiting();
    const second = await waiting();
    const res = await record(volunteer, first.id, { outcome: 'shortage' });
    expect(res.status).toBe(200);
    expect(res.body.data.application).toMatchObject({ status: 'waitlisted', outcome: 'shortage' });
    const waitlistedAt = await h.db.query('SELECT waitlisted_at FROM applications WHERE id = $1', [
      first.id,
    ]);
    expect(waitlistedAt.rows[0]!.waitlisted_at).not.toBeNull();
    expect(await movementsOf(first.id)).toEqual([]);
    expect((await auditsOf(first.id)).map((a) => a.action)).toEqual(['outcome.shortage']);
    expect(
      (await record(volunteer, second.id, { outcome: 'shortage', reason: 'চাল শেষ' })).status,
    ).toBe(200);
    // one open alert per area of the session, however many go back there
    const alerts = await alertsOf('stock_shortage');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ subject_type: 'area', subject_id: world.dhaka.division });
    expect(await notificationsOf(h.db, 'stock_shortage', world.users.monitoring)).toHaveLength(1);
    expect(await notificationsOf(h.db, 'stock_shortage', world.users.pm)).toHaveLength(1);
    // the RPM of the area is told as well, and no other RPM
    expect(await notificationsOf(h.db, 'stock_shortage', world.users.rpmDhaka)).toHaveLength(1);
    expect(await notificationsOf(h.db, 'stock_shortage', world.users.rpmRangpur)).toEqual([]);
  });

  it('counts damaged goods with their reason and raises an alert that says the photos are missing', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const noPhoto = await record(volunteer, app.id, {
      outcome: 'damaged',
      reason: 'বৃষ্টিতে ভিজে গেছে',
    });
    expect(noPhoto.status).toBe(422);
    const res = await record(volunteer, app.id, {
      outcome: 'damaged',
      reason: 'বৃষ্টিতে ভিজে গেছে',
      photoCount: 1,
    });
    expect(res.status).toBe(200);
    expect(await applicationRow(app.id)).toMatchObject({
      status: 'implementation',
      stage: null,
      outcome: 'damaged',
    });
    expect(await movementsOf(app.id)).toEqual([
      { kind: 'damaged', quantity: 1, reason: 'বৃষ্টিতে ভিজে গেছে' },
    ]);
    // an application counts damaged goods once
    const again = await record(volunteer, app.id, {
      outcome: 'damaged',
      reason: 'আবার ভিজে গেছে',
      photoCount: 1,
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('distribution.damaged_once');
    expect(await movementsOf(app.id)).toHaveLength(1);
    const alert = (await alertsOf('damaged_goods')).find((a) => a.subject_id === res.body.data.id);
    // the alert lies in the area of the row's application
    const region = await h.db.query<{ region_location_id: string }>(
      'SELECT region_location_id FROM applications WHERE id = $1',
      [app.id],
    );
    expect(alert).toMatchObject({
      subject_type: 'activity',
      location_id: region.rows[0]?.region_location_id,
      details: { applicationId: app.id, photosIn: false },
    });
    expect(await notificationsOf(h.db, 'damaged_goods', world.users.monitoring)).not.toHaveLength(
      0,
    );
    // another package may still reach the beneficiary
    expect((await record(volunteer, app.id, { outcome: 'distributed' })).status).toBe(200);
    expect((await movementsOf(app.id)).map((m) => m.kind)).toEqual(['damaged', 'distributed']);
  });
});

describe('a reported death or relocation', () => {
  it('waits for an official, who confirms it, closes the application, and may set it back', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const res = await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'deceased',
      reason: 'প্রতিবেশী জানালেন',
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ reportedStatus: 'deceased', reportState: 'pending' });
    expect(await applicationRow(app.id)).toMatchObject({
      status: 'implementation',
      outcome: 'deceased_relocated',
    });
    // the application waits: no other row while the report is open
    const meanwhile = await record(volunteer, app.id, { outcome: 'distributed' });
    expect(meanwhile.status).toBe(409);
    expect(meanwhile.body.error.code).toBe('distribution.report_pending');
    // a volunteer cannot decide it
    expect((await decide(volunteer, app.id, 'confirm')).status).toBe(403);

    const rpm = await as(world.users.rpmDhaka);
    const noReason = await api()
      .post(`/api/v1/applications/${app.id}/distribution/status-report/confirm`)
      .set(bearer(rpm))
      .send({});
    expect(noReason.status).toBe(422);
    const confirmed = await decide(rpm, app.id, 'confirm');
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data).toMatchObject({
      reportState: 'confirmed',
      application: { status: 'closed', outcome: 'not_distributed' },
    });
    const person = await h.db.query<{ status: string }>(
      'SELECT status FROM beneficiaries WHERE id = $1',
      [app.beneficiaryId],
    );
    expect(person.rows[0]!.status).toBe('deceased');
    expect(await movementsOf(app.id)).toEqual([]);
    expect(await ledgerOf(app.id)).toEqual([]);
    // decided once
    expect((await decide(rpm, app.id, 'decline')).status).toBe(409);

    // an official of another region does not reach the report
    const rangpurRpm = await as(world.users.rpmRangpur);
    const elsewhere = await decide(rangpurRpm, app.id, 'revert', 'ভুল খবর ছিল');
    expect(elsewhere.status).toBe(404);
    expect(elsewhere.body.error.code).toBe('permission.not_found');

    const back = await decide(rpm, app.id, 'revert', 'ভুল খবর ছিল');
    expect(back.status).toBe(200);
    expect(back.body.data.reportState).toBe('reverted');
    const restored = await h.db.query<{ status: string }>(
      'SELECT status FROM beneficiaries WHERE id = $1',
      [app.beneficiaryId],
    );
    expect(restored.rows[0]!.status).toBe('active');
    expect((await decide(rpm, app.id, 'revert')).status).toBe(409);
  });

  it('shows the report on the office record with the decisions each caller may take, and tells the area', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const before = await notificationsOf(h.db, 'distribution_report', world.users.rpmDhaka);
    await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'deceased',
      reason: 'প্রতিবেশী জানালেন',
    });
    // the RPM and the Project Executive of the volunteer's area hear of it, with a link to the
    // application; the RPM of another region and the program's PM do not
    const told = await notificationsOf(h.db, 'distribution_report', world.users.rpmDhaka);
    expect(told).toHaveLength(before.length + 1);
    expect(told.at(-1)!.params).toMatchObject({ applicationId: app.id });
    expect(await toldOf(app.id)).toEqual([world.users.rpmDhaka, world.users.executive].sort());

    const read = async (s: Session) =>
      (await api().get(`/api/v1/applications/${app.id}`).set(bearer(s))).body.data;
    const rpm = await as(world.users.rpmDhaka);
    expect(await read(rpm)).toMatchObject({
      distributionReport: {
        reportedStatus: 'deceased',
        state: 'pending',
        reason: 'প্রতিবেশী জানালেন',
        reportedOn: DAY,
        decidedAt: null,
        decidedBy: null,
      },
      reportDecisions: ['confirm', 'decline'],
    });
    // the volunteer's own read carries no report and no decision
    expect(await read(volunteer)).toMatchObject({ distributionReport: null, reportDecisions: [] });

    expect((await decide(rpm, app.id, 'confirm', 'ইউপি সদস্য নিশ্চিত করেছেন')).status).toBe(200);
    const after = await read(rpm);
    expect(after.distributionReport).toMatchObject({
      state: 'confirmed',
      decisionReason: 'ইউপি সদস্য নিশ্চিত করেছেন',
    });
    expect(after.distributionReport.decidedBy).toEqual(expect.any(String));
    expect(after.reportDecisions).toEqual(['revert']);
    // no other report of the person keeps the status
    expect(after.distributionReport.statusKeptBy).toBeNull();
  });

  it('tells the program’s PM where the area has no RPM or Executive, and oversight where the program has no PM', async () => {
    const volunteer = await as(world.users.general);
    const report = async (applicationId: string) =>
      expect(
        (
          await record(volunteer, applicationId, {
            outcome: 'deceased_relocated',
            status: 'deceased',
            reason: 'প্রতিবেশী জানালেন',
          })
        ).status,
      ).toBe(200);
    // the program's other project has no area RPM and no Executive
    const onA2 = await another((await waiting()).beneficiaryId);
    await report(onA2.id);
    expect(await toldOf(onA2.id)).toEqual([world.users.pm]);

    // without a PM for the program, the oversight roles hear of it
    await h.db.query('UPDATE programs SET pm_user_id = NULL WHERE id = $1', [world.a1.program]);
    try {
      const orphan = await another((await waiting()).beneficiaryId);
      await report(orphan.id);
      expect(await toldOf(orphan.id)).toEqual(
        [world.users.admin, world.users.head, world.users.monitoring].sort(),
      );
    } finally {
      await h.db.query('UPDATE programs SET pm_user_id = $1 WHERE id = $2', [
        world.users.pm,
        world.a1.program,
      ]);
    }
  });

  it('shows the report only to the officials who work on it and to oversight', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'deceased',
      reason: 'প্রতিবেশী জানালেন',
    });
    const read = async (userId: string) =>
      api()
        .get(`/api/v1/applications/${app.id}`)
        .set(bearer(await as(userId)));
    for (const reader of [
      world.users.rpmDhaka,
      world.users.executive,
      world.users.pm,
      world.users.monitoring,
      world.users.head,
      world.users.admin,
    ]) {
      const res = await read(reader);
      expect(res.status).toBe(200);
      expect(res.body.data.distributionReport).toMatchObject({ state: 'pending' });
    }
    // oversight decides too: the Monitoring Team holds the decision as a global role
    expect((await read(world.users.monitoring)).body.data.reportDecisions).toEqual([
      'confirm',
      'decline',
    ]);
    // the Procurement Team, who reads the official section, and a Media or Finance Team member
    // who may open the application do not read the report
    for (const role of ['procurement_team', 'media_team', 'finance_team']) {
      const other = (await account(h.db, { kind: 'staff', role })) as Account;
      accounts.set(other.id, other);
      await h.db.query(
        `INSERT INTO user_permissions (id, user_id, permission_name, effect, scope_type, scope_ref, reason, granted_by)
         VALUES ($1, $2, 'application.view', 'grant', 'PROJECT', $3, 'Test grant', $4)`,
        [randomUUID(), other.id, world.a1.id, world.users.head],
      );
      const res = await read(other.id);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ distributionReport: null, reportDecisions: [] });
    }

    // a volunteer who reaches the application reads neither
    expect((await read(world.users.general)).body.data).toMatchObject({
      distributionReport: null,
      reportDecisions: [],
    });
    // an RPM of another region does not reach the application, nor decide on its report
    expect((await read(world.users.rpmRangpur)).status).toBe(404);
    expect((await decide(await as(world.users.rpmRangpur), app.id, 'confirm')).status).toBe(404);
  });

  it('sets back only the status its confirmation wrote', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'relocated',
      reason: 'ঢাকায় চলে গেছেন',
    });
    const rpm = await as(world.users.rpmDhaka);
    expect((await decide(rpm, app.id, 'confirm')).status).toBe(200);
    // the profile's status changed again after the confirmation
    await h.db.query(`UPDATE beneficiaries SET status = 'deceased' WHERE id = $1`, [
      app.beneficiaryId,
    ]);
    const back = await decide(rpm, app.id, 'revert', 'ভুল খবর ছিল');
    expect(back.status).toBe(409);
    expect(back.body.error.code).toBe('distribution.status_changed');
    const person = await h.db.query<{ status: string }>(
      'SELECT status FROM beneficiaries WHERE id = $1',
      [app.beneficiaryId],
    );
    expect(person.rows[0]!.status).toBe('deceased');
  });

  /** The person's second application, on the program's other project, with its number. */
  async function another(beneficiaryId: string, loc = world.dhaka) {
    const id = (await f.application(
      h.db,
      { project: world.a2, loc },
      {
        beneficiary_id: beneficiaryId,
        owner_volunteer_id: await volunteerOf(world.users.general),
        created_by_user_id: world.users.general,
        status: 'implementation',
        approved_at: new Date('2026-11-05T06:00:00Z'),
        app_no: `APP-${randomUUID().slice(0, 8)}`,
      },
    )) as string;
    const { rows } = await h.db.query<{ app_no: string }>(
      'SELECT app_no FROM applications WHERE id = $1',
      [id],
    );
    return { id, appNo: rows[0]!.app_no };
  }
  /** A report written by the volunteer and confirmed by the program's PM. */
  async function confirmedReport(applicationId: string, status: 'deceased' | 'relocated') {
    const volunteer = await as(world.users.general);
    const written = await record(volunteer, applicationId, {
      outcome: 'deceased_relocated',
      status,
      reason: 'প্রতিবেশী জানালেন',
    });
    expect(written.status).toBe(200);
    expect((await decide(await as(world.users.pm), applicationId, 'confirm')).status).toBe(200);
  }
  async function statusOf(beneficiaryId: string) {
    return (
      await h.db.query<{ status: string }>('SELECT status FROM beneficiaries WHERE id = $1', [
        beneficiaryId,
      ])
    ).rows[0]!.status;
  }
  async function statusChanges(beneficiaryId: string) {
    return (
      await h.db.query<{ old: { status: string }; new: { status: string } }>(
        `SELECT old, new FROM audit_log WHERE entity_type = 'beneficiary' AND entity_id = $1
            AND action = 'beneficiary.status_changed' ORDER BY created_at`,
        [beneficiaryId],
      )
    ).rows;
  }

  it('keeps the status while another confirmed report of the person stands, and names it to a reader who reaches it', async () => {
    const first = await waiting();
    // the second application lies in another region, outside the Dhaka RPM's reach
    const second = await another(first.beneficiaryId, world.rangpur);
    await confirmedReport(first.id, 'deceased');
    await confirmedReport(second.id, 'deceased');
    const changes = (await statusChanges(first.beneficiaryId)).length;

    const rpm = await as(world.users.rpmDhaka);
    const back = await decide(rpm, first.id, 'revert', 'ভুল খবর ছিল');
    expect(back.status).toBe(200);
    expect(back.body.data.reportState).toBe('reverted');
    expect(await statusOf(first.beneficiaryId)).toBe('deceased');
    expect(await statusChanges(first.beneficiaryId)).toHaveLength(changes);
    expect((await auditsOf(first.id)).map((a) => a.action)).toContain(
      'distribution.report_reverted',
    );

    const read = async (userId: string) =>
      (
        await api()
          .get(`/api/v1/applications/${first.id}`)
          .set(bearer(await as(userId)))
      ).body.data;
    // the PM reaches the other application and is told which one keeps the status
    expect((await read(world.users.pm)).distributionReport.statusKeptBy).toEqual({
      applicationId: second.id,
      appNo: second.appNo,
    });
    // the Dhaka RPM does not reach it and learns only that one does, not which
    expect((await read(world.users.rpmDhaka)).distributionReport.statusKeptBy).toEqual({
      applicationId: null,
      appNo: null,
    });

    // the last confirmed report set back gives the person the status from before the first
    expect((await decide(await as(world.users.pm), second.id, 'revert', 'ভুল খবর')).status).toBe(
      200,
    );
    expect(await statusOf(first.beneficiaryId)).toBe('active');
    expect((await statusChanges(first.beneficiaryId)).at(-1)).toMatchObject({
      old: { status: 'deceased' },
      new: { status: 'active' },
    });
    expect((await read(world.users.pm)).distributionReport.statusKeptBy).toBeNull();
  });

  it('gives back the status from before the first confirmation in either order, across a relocation and a death', async () => {
    // the relocation set back first leaves the death; the death set back first leaves the
    // relocation standing, so the person is relocated, not dead
    for (const [order, between] of [
      [['first', 'second'], 'deceased'],
      [['second', 'first'], 'relocated'],
    ] as const) {
      const first = await waiting();
      const person = first.beneficiaryId;
      const apps = { first, second: await another(person) };
      await confirmedReport(apps.first.id, 'relocated');
      await confirmedReport(apps.second.id, 'deceased');
      expect(await statusOf(person)).toBe('deceased');
      const pm = await as(world.users.pm);
      expect((await decide(pm, apps[order[0]].id, 'revert', 'ভুল খবর')).status).toBe(200);
      expect(await statusOf(person)).toBe(between);
      expect((await decide(pm, apps[order[1]].id, 'revert', 'ভুল খবর')).status).toBe(200);
      expect(await statusOf(person)).toBe('active');
    }
  });

  it('gives back a reported status the person already had before the first confirmation', async () => {
    const app = await waiting();
    await h.db.query(`UPDATE beneficiaries SET status = 'relocated' WHERE id = $1`, [
      app.beneficiaryId,
    ]);
    await confirmedReport(app.id, 'deceased');
    expect(await statusOf(app.beneficiaryId)).toBe('deceased');
    const back = await decide(await as(world.users.pm), app.id, 'revert', 'ভুল খবর');
    expect(back.status).toBe(200);
    expect(await statusOf(app.beneficiaryId)).toBe('relocated');
  });

  it('keeps a death decided elsewhere when a later report is set back', async () => {
    const app = await waiting();
    await h.db.query(`UPDATE beneficiaries SET status = 'deceased' WHERE id = $1`, [
      app.beneficiaryId,
    ]);
    // a house's succession, say, writes the status with no report behind it
    await h.db.query(
      `INSERT INTO audit_log (id, action, entity_type, entity_id, old, new)
       VALUES ($1, 'beneficiary.status_changed', 'beneficiary', $2,
               '{"status":"active"}', '{"status":"deceased"}')`,
      [randomUUID(), app.beneficiaryId],
    );
    await confirmedReport(app.id, 'relocated');
    const back = await decide(await as(world.users.pm), app.id, 'revert', 'ভুল খবর');
    expect(back.status).toBe(200);
    expect(await statusOf(app.beneficiaryId)).toBe('deceased');
  });

  it('names no keeper on a report set back before the other report was confirmed', async () => {
    const first = await waiting();
    const second = await another(first.beneficiaryId);
    await confirmedReport(first.id, 'deceased');
    const pm = await as(world.users.pm);
    expect((await decide(pm, first.id, 'revert', 'ভুল খবর')).status).toBe(200);
    expect(await statusOf(first.beneficiaryId)).toBe('active');
    // a later report of the person did not keep the status this set-back gave back
    await confirmedReport(second.id, 'deceased');
    const read = await api().get(`/api/v1/applications/${first.id}`).set(bearer(pm));
    expect(read.body.data.distributionReport).toMatchObject({
      state: 'reverted',
      statusKeptBy: null,
    });
  });

  it('leaves the decision on a report to an official other than the one who wrote it', async () => {
    const app = await waiting();
    const rpm = await as(world.users.rpmDhaka);
    expect(
      (
        await record(rpm, app.id, {
          outcome: 'deceased_relocated',
          status: 'deceased',
          reason: 'প্রতিবেশী জানিয়েছেন',
        })
      ).status,
    ).toBe(200);
    // the writer hears nothing of their own report; the area's Executive does
    expect(await toldOf(app.id)).toEqual([world.users.executive]);
    // the writer's record offers no decision on it
    const mine = await api().get(`/api/v1/applications/${app.id}`).set(bearer(rpm));
    expect(mine.body.data).toMatchObject({
      distributionReport: { state: 'pending' },
      reportDecisions: [],
    });
    for (const decision of ['confirm', 'decline']) {
      const own = await decide(rpm, app.id, decision);
      expect(own.status).toBe(403);
      expect(own.body.error.code).toBe('distribution.report_own');
    }
    expect(await applicationRow(app.id)).toMatchObject({ status: 'implementation' });
    // the program's PM decides it
    const pm = await as(world.users.pm);
    expect((await decide(pm, app.id, 'confirm')).status).toBe(200);
    expect(await applicationRow(app.id)).toMatchObject({ status: 'closed' });
  });

  it('confirms a report the project close left open, writing the status on the closed application', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'deceased',
      reason: 'প্রতিবেশী জানালেন',
    });
    // the project closed while the report waited, as the close writes it
    await h.db.query(
      `UPDATE applications SET closed_from_status = status, closed_from_outcome = outcome,
              outcome = 'not_distributed', status = 'closed' WHERE id = $1`,
      [app.id],
    );
    const rpm = await as(world.users.rpmDhaka);
    const offered = await api().get(`/api/v1/applications/${app.id}`).set(bearer(rpm));
    expect(offered.body.data.reportDecisions).toEqual(['confirm', 'decline']);
    const confirmed = await decide(rpm, app.id, 'confirm');
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data).toMatchObject({
      reportState: 'confirmed',
      application: { status: 'closed', outcome: 'not_distributed' },
    });
    const person = await h.db.query<{ status: string }>(
      'SELECT status FROM beneficiaries WHERE id = $1',
      [app.beneficiaryId],
    );
    expect(person.rows[0]!.status).toBe('deceased');
  });

  it('leaves the application waiting for its package when the report is turned down', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    // the beneficiary was away on the first day
    await record(volunteer, app.id, { outcome: 'absent', reason: 'বাড়িতে ছিলেন না' });
    await record(volunteer, app.id, {
      outcome: 'deceased_relocated',
      status: 'relocated',
      reason: 'ঢাকায় চলে গেছেন',
    });
    const executive = await as(world.users.executive);
    const declined = await decide(executive, app.id, 'decline', 'তিনি এলাকাতেই আছেন');
    expect(declined.status).toBe(200);
    expect(declined.body.data).toMatchObject({
      reportState: 'declined',
      // the outcome before the report comes back
      application: { status: 'implementation', outcome: 'absent' },
    });
    const person = await h.db.query<{ status: string }>(
      'SELECT status FROM beneficiaries WHERE id = $1',
      [app.beneficiaryId],
    );
    expect(person.rows[0]!.status).toBe('active');
    expect((await record(volunteer, app.id, { outcome: 'distributed' })).status).toBe(200);
  });
});

describe('who records a row', () => {
  it('lets an RPM record for a volunteer of the region, naming the RPM in the audit', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const app = await waiting();
    const res = await record(rpm, app.id, { outcome: 'distributed' });
    expect(res.status).toBe(200);
    const [audit] = await auditsOf(app.id);
    expect(audit).toMatchObject({
      action: 'stage.distributed',
      actor_user_id: world.users.rpmDhaka,
      on_behalf_of_user_id: world.users.general,
    });
    // the package left the volunteer's hands
    const moved = await h.db.query<{ volunteer_id: string; created_by: string }>(
      `SELECT m.volunteer_id, m.created_by FROM stock_movements m
         JOIN activities a ON a.id = m.activity_id WHERE a.application_id = $1`,
      [app.id],
    );
    expect(moved.rows[0]).toEqual({
      volunteer_id: await volunteerOf(world.users.general),
      created_by: world.users.rpmDhaka,
    });
  });

  it('hides the application from an RPM of another region and from another volunteer', async () => {
    const app = await waiting();
    const rangpurRpm = await as(world.users.rpmRangpur);
    expect((await record(rangpurRpm, app.id, { outcome: 'distributed' })).status).toBe(404);
    const other = await as(world.users.rangpurVolunteer);
    expect((await record(other, app.id, { outcome: 'distributed' })).status).toBe(404);
    // the PM holds no right to record a distribution
    const pm = await as(world.users.pm);
    expect((await record(pm, app.id, { outcome: 'distributed' })).status).toBe(403);
    expect(await movementsOf(app.id)).toEqual([]);
  });

  it('takes no package the volunteer no longer holds', async () => {
    const volunteer = await as(world.users.general);
    const volunteerId = await volunteerOf(world.users.general);
    const app = await waiting();
    const inHand = async () =>
      (
        await h.db.query<{ n: number }>(
          `SELECT COALESCE(SUM(CASE WHEN kind = 'received' THEN quantity
                    WHEN kind = 'distributed' THEN -quantity
                    WHEN kind = 'damaged' AND activity_id IS NOT NULL THEN -quantity
                    ELSE 0 END), 0)::int AS n
             FROM stock_movements WHERE project_id = $1 AND volunteer_id = $2`,
          [world.a1.id, volunteerId],
        )
      ).rows[0]!.n;
    const left = await inHand();
    expect(left).toBeGreaterThan(0);
    const move = (kind: string, quantity: number) =>
      h.db.query(
        `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
         VALUES ($1, $2, $3, 'package', $4, $5)`,
        [randomUUID(), world.a1.id, volunteerId, kind, quantity],
      );
    // every package the volunteer received is given out
    await move('distributed', left);
    for (const body of [
      { outcome: 'distributed' },
      { outcome: 'damaged', reason: 'বৃষ্টিতে ভিজে গেছে', photoCount: 1 },
    ]) {
      const refused = await record(volunteer, app.id, body);
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('distribution.no_package_in_hand');
    }
    expect(await movementsOf(app.id)).toEqual([]);
    // a row that hands nothing over needs no package
    expect(
      (await record(volunteer, app.id, { outcome: 'absent', reason: 'বাড়িতে ছিলেন না' })).status,
    ).toBe(200);
    // a new receipt puts packages back in hand
    await move('received', left);
    expect((await record(volunteer, app.id, { outcome: 'distributed' })).status).toBe(200);
    expect(await inHand()).toBe(left - 1);
  });

  it('refuses a client id already used by another caller or for another application', async () => {
    const volunteer = await as(world.users.general);
    const first = await waiting();
    const clientUuid = randomUUID();
    expect(
      (await record(volunteer, first.id, { clientUuid, outcome: 'absent', reason: 'নেই' })).status,
    ).toBe(200);
    const second = await waiting();
    const elsewhere = await record(volunteer, second.id, { clientUuid, outcome: 'distributed' });
    expect(elsewhere.status).toBe(409);
    expect(elsewhere.body.error.code).toBe('distribution.row_taken');
    expect(elsewhere.body.data).toBeUndefined();
    const rpm = await as(world.users.rpmDhaka);
    const byAnother = await record(rpm, first.id, { clientUuid, outcome: 'absent', reason: 'নেই' });
    expect(byAnother.status).toBe(409);
    expect(byAnother.body.error.code).toBe('distribution.row_taken');
    expect(await movementsOf(second.id)).toEqual([]);
  });
});

describe('the beneficiary profile', () => {
  it('shows the distribution with its project, day, volunteer and outcome', async () => {
    const volunteer = await as(world.users.general);
    const app = await waiting();
    const res = await record(volunteer, app.id, { outcome: 'distributed' });
    const rpm = await as(world.users.rpmDhaka);
    const profile = await api().get(`/api/v1/beneficiaries/${app.beneficiaryId}`).set(bearer(rpm));
    expect(profile.status).toBe(200);
    const name = await h.db.query<{ display_name: string }>(
      'SELECT display_name FROM users WHERE id = $1',
      [world.users.general],
    );
    expect(profile.body.data.distributions).toEqual([
      expect.objectContaining({
        id: res.body.data.id,
        applicationId: app.id,
        projectId: world.a1.id,
        outcome: 'distributed',
        volunteerName: name.rows[0]!.display_name,
      }),
    ]);
  });
});
