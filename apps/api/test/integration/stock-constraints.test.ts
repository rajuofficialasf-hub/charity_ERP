import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { cloneTemplate } from './support/db.js';
import { expectSqlError, SQLSTATE } from './support/expect-sql.js';
import * as f from './support/fixtures.js';

// The tables of the distribution workflow: a dispatch with its receipt, the remaining figure,
// the courier address and the death or relocation report of a distribution row
// (docs/database/DATABASE_SCHEMA.md, "Activities, stock and money").
let db: Client;
let drop: () => Promise<void>;
let loc: Awaited<ReturnType<typeof f.locationTree>>;
let proj: Awaited<ReturnType<typeof f.project>>;
let official: string;
let volunteerId: string;

const ADDRESS = JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'রংপুর সদর' });

beforeAll(async () => {
  ({ client: db, drop } = await cloneTemplate(inject('templateDb')));
  loc = await f.locationTree(db);
  proj = await f.project(db);
  official = (await f.user(db)) as string;
  volunteerId = await newVolunteer();
});
afterAll(async () => drop());

const newVolunteer = async (over?: Record<string, unknown>) =>
  (await f.volunteer(db, loc, (await f.user(db)) as string, over)) as string;

const dispatch = (over: Record<string, unknown> = {}) =>
  f.insert(db, 'stock_dispatches', {
    id: randomUUID(),
    project_id: proj.id,
    volunteer_id: volunteerId,
    quantity: 50,
    dispatched_on: '2026-12-10',
    courier_address: ADDRESS,
    dispatched_by: official,
    ...over,
  });

const receipt = (over: Record<string, unknown> = {}) => ({
  received_quantity: 50,
  received_on: '2026-12-11',
  planned_on: '2026-12-15',
  received_by: official,
  received_at: '2026-12-11T10:00:00Z',
  ...over,
});

describe('a dispatch of packages', () => {
  it('takes a number above zero, and several dispatches to the same volunteer', async () => {
    await dispatch();
    await dispatch({ quantity: 20 });
    await expectSqlError(dispatch({ quantity: 0 }), SQLSTATE.checkViolation);
    await expectSqlError(dispatch({ quantity: -5 }), SQLSTATE.checkViolation);
  });

  it('refuses a courier address that is not an object', async () => {
    await expectSqlError(dispatch({ courier_address: '"রংপুর"' }), SQLSTATE.checkViolation);
  });

  it('takes a receipt of every package, and refuses more than were sent', async () => {
    await dispatch(receipt());
    await expectSqlError(dispatch(receipt({ received_quantity: 51 })), SQLSTATE.checkViolation);
    await expectSqlError(dispatch(receipt({ received_quantity: -1 })), SQLSTATE.checkViolation);
  });

  it('needs a reason when fewer packages arrived than were sent', async () => {
    await expectSqlError(dispatch(receipt({ received_quantity: 48 })), SQLSTATE.checkViolation);
    await dispatch(receipt({ received_quantity: 48, shortfall_reason: 'দুটি প্যাকেট ছেঁড়া' }));
  });

  it('keeps a receipt whole: no number without its dates and who confirmed it', async () => {
    await expectSqlError(
      dispatch({ received_quantity: 50, received_by: official }),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(dispatch(receipt({ received_by: null })), SQLSTATE.checkViolation);
  });

  it('refuses a planned distribution day before the day the packages arrived', async () => {
    await expectSqlError(
      dispatch(receipt({ received_on: '2026-12-12', planned_on: '2026-12-11' })),
      SQLSTATE.checkViolation,
    );
  });
});

describe('the remaining figure', () => {
  const remainder = (over: Record<string, unknown> = {}) =>
    f.insert(db, 'stock_remainders', {
      id: randomUUID(),
      project_id: proj.id,
      volunteer_id: volunteerId,
      quantity: 3,
      note: 'অফিসে ফেরত দেওয়া হয়েছে',
      reported_by: official,
      reported_at: '2026-12-20T10:00:00Z',
      ...over,
    });

  it('is one row per volunteer and project', async () => {
    const other = await newVolunteer();
    await remainder({ volunteer_id: other });
    await expectSqlError(remainder({ volunteer_id: other }), SQLSTATE.uniqueViolation);
  });

  it('says what was done with what remains, and is never below zero', async () => {
    const other = newVolunteer;
    await expectSqlError(
      remainder({ volunteer_id: await other(), note: null }),
      SQLSTATE.checkViolation,
    );
    await remainder({ volunteer_id: await other(), quantity: 0, note: null });
    await expectSqlError(
      remainder({ volunteer_id: await other(), quantity: -1 }),
      SQLSTATE.checkViolation,
    );
  });

  it('is verified with both who and when, or not at all', async () => {
    const other = await newVolunteer();
    await expectSqlError(
      remainder({ volunteer_id: other, verified_by: official }),
      SQLSTATE.checkViolation,
    );
    await remainder({
      volunteer_id: other,
      verified_by: official,
      verified_at: '2026-12-21T10:00:00Z',
    });
  });
});

describe('the courier address on a volunteer', () => {
  it('is an object or nothing', async () => {
    const vol = await newVolunteer({ courier_address: ADDRESS });
    const { rows } = await db.query('SELECT courier_address FROM volunteers WHERE id = $1', [vol]);
    expect(rows[0].courier_address).toEqual(JSON.parse(ADDRESS));
    await expectSqlError(newVolunteer({ courier_address: '[1]' }), SQLSTATE.checkViolation);
  });
});

describe('a distribution row', () => {
  const activity = async (over: Record<string, unknown> = {}) =>
    f.insert(db, 'activities', {
      id: randomUUID(),
      project_id: proj.id,
      type: 'distribution',
      done_by: official,
      done_at: '2026-12-15T06:00:00Z',
      ...over,
    });

  const anApplication = async () =>
    f.application(db, { project: proj, loc }, { beneficiary_id: await f.beneficiary(db, loc) });

  it('points to the group activity of its day', async () => {
    const group = await activity();
    const row = await activity({ application_id: await anApplication() });
    await f.insert(db, 'distributions', { activity_id: row, group_activity_id: group });
    const { rows } = await db.query(
      'SELECT group_activity_id FROM distributions WHERE activity_id = $1',
      [row],
    );
    expect(rows[0].group_activity_id).toBe(group);
  });

  it('keeps one group activity per volunteer and day', async () => {
    const by = (await f.user(db)) as string;
    await activity({ done_by: by });
    await expectSqlError(activity({ done_by: by }), SQLSTATE.uniqueViolation);
    await activity({ done_by: by, done_at: '2026-12-16T06:00:00Z' });
  });

  it('reports a death or a relocation, waiting until an official decides with a reason', async () => {
    const row = async () => activity({ application_id: await anApplication() });
    await f.insert(db, 'distributions', {
      activity_id: await row(),
      reported_status: 'deceased',
      report_state: 'pending',
    });
    await f.insert(db, 'distributions', {
      activity_id: await row(),
      reported_status: 'relocated',
      report_state: 'confirmed',
      decided_by: official,
      decided_at: '2026-12-16T06:00:00Z',
      decision_reason: 'ফোনে নিশ্চিত হয়েছি',
    });
    await expectSqlError(
      f.insert(db, 'distributions', {
        activity_id: await row(),
        reported_status: 'missing',
        report_state: 'pending',
      }),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      f.insert(db, 'distributions', { activity_id: await row(), reported_status: 'deceased' }),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      f.insert(db, 'distributions', {
        activity_id: await row(),
        reported_status: 'deceased',
        report_state: 'declined',
      }),
      SQLSTATE.checkViolation,
    );
  });
});

describe('the stock account view', () => {
  it('shows a remaining figure that has no movement beside it, as unbalanced', async () => {
    const vol = await newVolunteer();
    await f.insert(db, 'stock_remainders', {
      id: randomUUID(),
      project_id: proj.id,
      volunteer_id: vol,
      quantity: 4,
      note: 'অফিসে ফেরত',
      reported_by: official,
      reported_at: '2026-12-20T10:00:00Z',
    });
    const { rows } = await db.query(
      `SELECT item, sent::int, remaining::int, balanced FROM stock_balances WHERE volunteer_id = $1`,
      [vol],
    );
    expect(rows).toEqual([{ item: 'package', sent: 0, remaining: 4, balanced: false }]);
  });

  it('refuses a remaining figure written as a movement', async () => {
    await expectSqlError(
      f.insert(db, 'stock_movements', {
        id: randomUUID(),
        project_id: proj.id,
        volunteer_id: volunteerId,
        item: 'package',
        kind: 'remaining',
        quantity: 1,
      }),
      SQLSTATE.checkViolation,
    );
  });

  it('reads the remaining figure from the volunteer’s statement', async () => {
    const vol = await newVolunteer();
    const move = (kind: string, quantity: number) =>
      f.insert(db, 'stock_movements', {
        id: randomUUID(),
        project_id: proj.id,
        volunteer_id: vol,
        item: 'package',
        kind,
        quantity,
      });
    await move('sent', 10);
    await move('distributed', 7);
    await move('damaged', 1);
    await f.insert(db, 'stock_remainders', {
      id: randomUUID(),
      project_id: proj.id,
      volunteer_id: vol,
      quantity: 2,
      note: 'অফিসে ফেরত',
      reported_by: official,
      reported_at: '2026-12-20T10:00:00Z',
    });
    const { rows } = await db.query(
      `SELECT sent::int, distributed::int, remaining::int, damaged::int, balanced FROM stock_balances WHERE volunteer_id = $1`,
      [vol],
    );
    expect(rows).toEqual([{ sent: 10, distributed: 7, remaining: 2, damaged: 1, balanced: true }]);
  });
});
