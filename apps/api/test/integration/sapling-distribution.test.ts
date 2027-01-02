import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, type Session } from './support/auth-app.js';
import { settleDistributionsAtClose } from '../../src/services/stock-account.js';
import { issueWorld, type IssueWorld } from './support/issues.js';

// The saplings given on the day of a tree planting session: each row gives a number, the stock
// counts saplings, the application is handed over once its rows reach the approved number and
// its cost is the saplings approved times the cost of one, and the office reads who got how
// many on which day.

const TREES = {
  workflow: 'open_application_visit',
  code: 'TRD',
  name: { bn: 'বৃক্ষরোপণ', en: 'Tree planting' },
};

let w: IssueWorld;
let giver: { userId: string; volunteerId: string };

beforeAll(async () => {
  w = await issueWorld(TREES);
  await w.h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, '{}')
     ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true`,
    [randomUUID(), w.project],
  );
  await w.h.db.query(
    'UPDATE projects SET cost_per_beneficiary = 25.00, target_beneficiaries = 1000 WHERE id = $1',
    [w.project],
  );
  giver = await w.worker('general');
  // fifty saplings sent to the volunteer, and their receipt confirmed
  await w.h.db.query(
    `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address,
       dispatched_by, received_quantity, received_on, planned_on, received_by, received_at)
     VALUES ($1, $2, $3, 50, '2026-11-10', $4, $5, 50, '2026-11-11', '2026-11-20', $6, now())`,
    [
      randomUUID(),
      w.project,
      giver.volunteerId,
      JSON.stringify({ name: 'নার্সারি', address: 'সাভার, ঢাকা' }),
      w.world.users.rpmDhaka,
      giver.userId,
    ],
  );
  for (const kind of ['sent', 'received'])
    await w.h.db.query(
      `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
       VALUES ($1, $2, $3, 'package', $4, 50)`,
      [randomUUID(), w.project, giver.volunteerId, kind],
    );
});
afterAll(async () => w.h.close());

const rpm = () => w.as(w.world.users.rpmDhaka);

/** An approved application of the volunteer, waiting for its saplings. */
async function approvedFor(units: number) {
  const app = await w.house({ status: 'implementation', owner: giver.volunteerId });
  await w.h.db.query(
    `UPDATE applications SET kind_code = 'personal_garden', requested_units = $2, approved_units = $2
      WHERE id = $1`,
    [app.id, units],
  );
  return app;
}

const give = (s: Session, applicationId: string, body: Record<string, unknown>) =>
  w
    .api()
    .put(`/api/v1/applications/${applicationId}/distribution`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), outcome: 'distributed', photoCount: 1, ...body });

const stateOf = async (id: string) =>
  (
    await w.h.db.query<{ status: string; stage: string | null; outcome: string | null }>(
      'SELECT status, stage, outcome FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0]!;

const spentOf = async (id: string) =>
  (
    await w.h.db.query<{ amount: string }>(
      `SELECT amount::text FROM budget_ledger WHERE application_id = $1 AND bucket = 'spent'`,
      [id],
    )
  ).rows;

/** The row's photo, on the server. */
async function photo(s: Session, activityId: string) {
  const now = Date.now();
  const res = await w.uploadPhoto(s, activityId, 'distribution_proof', {
    kind: 'distribution_proof',
    entityType: 'activity',
    capturedAt: new Date(now - 120_000).toISOString(),
    recordCreatedAt: new Date(now - 60_000).toISOString(),
    gps: { lat: 23.81, lng: 90.41, accuracyM: 8 },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

describe('the saplings given on the day', () => {
  it('leaves the application waiting for the rest, then hands it over and books its cost', async () => {
    const app = await approvedFor(40);
    const s = await w.as(giver.userId);
    // one photo for the application: the row that gives the rest carries it
    const first = await give(s, app.id, { on: '2026-11-20', units: 25, photoCount: 0 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data).toMatchObject({ outcome: 'partial', units: 25 });
    expect(await stateOf(app.id)).toMatchObject({
      status: 'implementation',
      stage: 'distributed',
      outcome: 'partial',
    });
    // the phone lists it with fifteen still to give
    const [set] = (await w.snapshot(s)).distribution;
    expect(set.countsUnits).toBe(true);
    expect(set.waiting).toEqual([
      expect.objectContaining({
        applicationId: app.id,
        kindCode: 'personal_garden',
        approvedUnits: 40,
        givenUnits: 25,
      }),
    ]);
    // more than is left is refused
    const over = await give(s, app.id, { on: '2026-11-21', units: 16 });
    expect(over.status).toBe(422);
    expect(over.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'units', code: 'validation.units_over_left' }),
    );
    const rest = await give(s, app.id, { on: '2026-11-21', units: 15 });
    expect(rest.status, JSON.stringify(rest.body)).toBe(200);
    expect(rest.body.data).toMatchObject({ outcome: 'distributed', units: 15 });
    // the cost waits for the photo, once for the application
    expect(await spentOf(app.id)).toEqual([]);
    await photo(s, rest.body.data.id as string);
    expect(await stateOf(app.id)).toMatchObject({ status: 'completed' });
    expect(await spentOf(app.id)).toEqual([{ amount: '1000.00' }]);
    const moved = await w.h.db.query<{ quantity: number }>(
      `SELECT m.quantity FROM stock_movements m JOIN activities t ON t.id = m.activity_id
        WHERE t.application_id = $1 AND m.kind = 'distributed' ORDER BY m.created_at`,
      [app.id],
    );
    expect(moved.rows.map((r) => r.quantity)).toEqual([25, 15]);
  });

  it('asks the number, refuses package items, and gives no more than the volunteer holds', async () => {
    const app = await approvedFor(30);
    const s = await w.as(giver.userId);
    const none = await give(s, app.id, { on: '2026-11-22' });
    expect(none.status).toBe(422);
    expect(none.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'units', code: 'validation.required' }),
    );
    const items = await give(s, app.id, {
      on: '2026-11-22',
      outcome: 'partial',
      items: [
        { code: 'rice', received: true },
        { code: 'oil', received: false },
      ],
    });
    expect(items.status).toBe(422);
    expect(items.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'items', code: 'validation.unknown_parameter' }),
    );
    // ten of the fifty are left in the volunteer's hands after the first application
    const held = await give(s, app.id, { on: '2026-11-22', units: 11 });
    expect(held.status).toBe(409);
    expect(held.body.error.code).toBe('distribution.no_package_in_hand');
    expect(await stateOf(app.id)).toMatchObject({ outcome: null });
  });

  it('records saplings lost after a part was given, on more than one day, and the rest waits', async () => {
    const app = await approvedFor(4);
    const s = await w.as(giver.userId);
    const part = await give(s, app.id, { on: '2026-11-23', units: 2, photoCount: 0 });
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    for (const on of ['2026-11-23', '2026-11-24']) {
      const lost = await give(s, app.id, {
        on,
        outcome: 'damaged',
        reason: 'চারা শুকিয়ে গেছে',
        units: 1,
      });
      expect(lost.status, JSON.stringify(lost.body)).toBe(200);
      expect(lost.body.data).toMatchObject({ outcome: 'damaged', units: 1 });
    }
    expect(await stateOf(app.id)).toMatchObject({ outcome: 'partial' });
    // nothing but the rest of it, or a loss, follows a part given
    const short = await give(s, app.id, { on: '2026-11-24', outcome: 'shortage' });
    expect(short.status).toBe(409);
    expect(short.body.error.code).toBe('distribution.not_waiting');
    const absent = await w
      .api()
      .put(`/api/v1/applications/${app.id}/distribution`)
      .set(bearer(s))
      .send({
        clientUuid: randomUUID(),
        outcome: 'absent',
        on: '2026-11-24',
        reason: 'বাড়িতে নেই',
        photoCount: 0,
        units: 2,
      });
    expect(absent.status).toBe(422);
  });

  it('reads the stock account in saplings', async () => {
    const res = await w
      .api()
      .get(`/api/v1/projects/${w.project}/stock`)
      .set(bearer(await rpm()));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.total).toMatchObject({
      sent: 50,
      received: 50,
      distributed: 42,
      damaged: 2,
    });
  });

  it('shows the office who got how many on which day, inside its areas only', async () => {
    const days = (s: Session) =>
      w.api().get(`/api/v1/projects/${w.project}/distribution-days`).set(bearer(s));
    const read = await days(await rpm());
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.meta.total).toBe(3);
    expect(
      read.body.data.map((r: { on: string; units: number; outcome: string }) => [
        r.on,
        r.units,
        r.outcome,
      ]),
    ).toEqual([
      ['2026-11-23', 2, 'partial'],
      ['2026-11-21', 15, 'distributed'],
      ['2026-11-20', 25, 'partial'],
    ]);
    expect(read.body.data[0]).toMatchObject({
      application: { kindCode: 'personal_garden' },
      volunteer: { id: giver.volunteerId },
    });
    // the days asked, both ends included
    const between = await w
      .api()
      .get(`/api/v1/projects/${w.project}/distribution-days?from=2026-11-21&to=2026-11-23`)
      .set(bearer(await rpm()));
    expect(between.status, JSON.stringify(between.body)).toBe(200);
    expect(between.body.data.map((r: { on: string }) => r.on)).toEqual([
      '2026-11-23',
      '2026-11-21',
    ]);
    expect(between.body.meta.total).toBe(2);
    const backwards = await w
      .api()
      .get(`/api/v1/projects/${w.project}/distribution-days?from=2026-11-23&to=2026-11-21`)
      .set(bearer(await rpm()));
    expect(backwards.status).toBe(422);
    const other = await days(await w.as(w.world.users.rpmRangpur));
    expect(other.status).toBe(200);
    expect(other.body.data).toEqual([]);
    expect((await days(await w.as(giver.userId))).status).toBe(403);
  });

  it('takes no number on a session that hands out packages', async () => {
    const world = await issueWorld({
      workflow: 'distribution',
      code: 'WNT',
      name: { bn: 'শীতবস্ত্র', en: 'Winter clothing' },
    });
    try {
      await world.h.db.query(
        `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
         VALUES ($1, $2, 'dispatch_receive', true, '{}')
         ON CONFLICT (project_id, component_key) DO UPDATE SET enabled = true`,
        [randomUUID(), world.project],
      );
      const v = await world.worker('general');
      const app = await world.house({ status: 'implementation', owner: v.volunteerId });
      const res = await world
        .api()
        .put(`/api/v1/applications/${app.id}/distribution`)
        .set(bearer(await world.as(v.userId)))
        .send({
          clientUuid: randomUUID(),
          outcome: 'distributed',
          on: '2026-11-20',
          photoCount: 1,
          units: 5,
        });
      expect(res.status).toBe(422);
      expect(res.body.error.details).toContainEqual(
        expect.objectContaining({ path: 'units', code: 'validation.unknown_parameter' }),
      );
    } finally {
      await world.h.close();
    }
  });

  it('books only the saplings given when the session closes with a part given', async () => {
    const app = await approvedFor(12);
    const s = await w.as(giver.userId);
    const part = await give(s, app.id, { on: '2026-11-25', units: 2, photoCount: 0 });
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    expect(await stateOf(app.id)).toMatchObject({ outcome: 'partial' });
    const { prisma, alerts } = w.h.container;
    await prisma.$transaction((tx) =>
      settleDistributionsAtClose(tx, alerts, {
        projectId: w.project,
        actor: w.world.users.rpmDhaka,
      }),
    );
    // two saplings at 25.00, not the twelve approved
    expect(await spentOf(app.id)).toEqual([{ amount: '50.00' }]);
  });
});
