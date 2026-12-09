import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { MemoryStore } from 'express-rate-limit';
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
import { createApp } from '../../src/app.js';
import { closeContainer, createContainer } from '../../src/container.js';
import { testEnv } from '../support/env.js';
import { withAppOrigin } from '../support/origin.js';
import * as f from './support/fixtures.js';

// The stock account of a distribution project: the cells per volunteer and for the project, the
// volunteer's remaining figure and the office's verification, and the close that balances the
// account or takes the PM's reason for the difference.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
let finance: string;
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
  finance = await make('staff')('finance_team');
});
afterAll(async () => h.close());

async function volunteerOf(userId: string) {
  return (
    await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId])
  ).rows[0]!.id;
}

/**
 * A running distribution project of the PM's program, with the two RPMs' areas, the Dhaka and the
 * Rangpur volunteer at work on it, a package of two items, the door-to-door photo rule and a cost
 * of 900 per beneficiary.
 */
async function distributionProject() {
  const p = await f.project(h.db, { status: 'active' });
  await h.db.query('UPDATE programs SET pm_user_id = $1 WHERE id = $2', [
    world.users.pm,
    p.program,
  ]);
  await h.db.query(
    `UPDATE projects SET cost_per_beneficiary = 900,
            workflow_snapshot = (SELECT definition FROM workflow_definitions WHERE id = $2)
      WHERE id = $1`,
    [p.id, p.workflow],
  );
  for (const [rpm, division] of [
    [world.users.rpmDhaka, world.dhaka.division],
    [world.users.rpmRangpur, world.rangpur.division],
  ] as const)
    await h.db.query(
      'INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)',
      [randomUUID(), p.id, division, rpm],
    );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, $3), ($4, $2, 'distribution', true, $5)`,
    [
      randomUUID(),
      p.id,
      JSON.stringify({ package_items: PACKAGE }),
      randomUUID(),
      JSON.stringify({ rule: 'individual' }),
    ],
  );
  for (const [user, division] of [
    [world.users.general, world.dhaka.division],
    [world.users.rangpurVolunteer, world.rangpur.division],
  ] as const)
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set,
         assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', $5, 'accepted')`,
      [randomUUID(), p.id, await volunteerOf(user), division, world.users.rpmDhaka],
    );
  return p;
}
type Project = Awaited<ReturnType<typeof distributionProject>>;

/** A dispatch of `sent` packages to the volunteer, confirmed with `received` of them. */
async function dispatch(project: Project, userId: string, sent: number, received = sent) {
  const volunteerId = await volunteerOf(userId);
  await h.db.query(
    `INSERT INTO stock_dispatches (id, project_id, volunteer_id, quantity, dispatched_on, courier_address,
       dispatched_by, received_quantity, received_on, planned_on, shortfall_reason, received_by, received_at)
     VALUES ($1, $2, $3, $4, '2026-11-10', $5, $6, $7, '2026-11-11', '2026-11-20', $8, $9, now())`,
    [
      randomUUID(),
      project.id,
      volunteerId,
      sent,
      JSON.stringify({ name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' }),
      world.users.rpmDhaka,
      received,
      received < sent ? 'পথে হারিয়েছে' : null,
      userId,
    ],
  );
  const movement = (kind: string, quantity: number) =>
    h.db.query(
      `INSERT INTO stock_movements (id, project_id, volunteer_id, item, kind, quantity)
       VALUES ($1, $2, $3, 'package', $4, $5)`,
      [randomUUID(), project.id, volunteerId, kind, quantity],
    );
  await movement('sent', sent);
  if (received > 0) await movement('received', received);
  if (received < sent) await movement('damaged', sent - received);
}

/** An approved application of the volunteer on the project, waiting for its package. */
async function waiting(project: Project, userId = world.users.general, loc = world.dhaka) {
  const beneficiaryId = (await f.beneficiary(h.db, loc)) as string;
  return (await f.application(
    h.db,
    { project, loc },
    {
      beneficiary_id: beneficiaryId,
      owner_volunteer_id: await volunteerOf(userId),
      created_by_user_id: userId,
      status: 'implementation',
      approved_at: new Date('2026-11-05T06:00:00Z'),
    },
  )) as string;
}

async function row(s: Session, applicationId: string, body: Record<string, unknown>) {
  return api()
    .put(`/api/v1/applications/${applicationId}/distribution`)
    .set(bearer(s))
    .send({ clientUuid: randomUUID(), on: DAY, photoCount: 0, ...body });
}

const stockOf = (s: Session, projectId: string) =>
  api().get(`/api/v1/projects/${projectId}/stock`).set(bearer(s));
const ownStock = (s: Session, projectId: string) =>
  api().get(`/api/v1/me/projects/${projectId}/stock`).set(bearer(s));
const remaining = (s: Session, projectId: string, body: unknown, ifMatch?: string) => {
  const req = api().put(`/api/v1/me/projects/${projectId}/remaining`).set(bearer(s));
  return (ifMatch ? req.set('If-Match', ifMatch) : req).send(body as object);
};
const verify = (s: Session, projectId: string, volunteerId: string, ifMatch?: string) => {
  const req = api()
    .post(`/api/v1/projects/${projectId}/stock/${volunteerId}/verify`)
    .set(bearer(s));
  return (ifMatch ? req.set('If-Match', ifMatch) : req).send({});
};

async function projectEtag(s: Session, projectId: string) {
  return (await api().get(`/api/v1/projects/${projectId}`).set(bearer(s))).headers.etag as string;
}
async function close(s: Session, projectId: string, body: Record<string, unknown> = {}) {
  return api()
    .post(`/api/v1/projects/${projectId}/close`)
    .set(bearer(s))
    .set('If-Match', await projectEtag(s, projectId))
    .send({ reason: 'কাজ শেষ', ...body });
}
async function startClosing(s: Session, projectId: string) {
  return api()
    .post(`/api/v1/projects/${projectId}/start-closing`)
    .set(bearer(s))
    .set('If-Match', await projectEtag(s, projectId))
    .send({ reason: 'কাজ শেষের পথে' });
}

async function applicationOf(id: string) {
  return (
    await h.db.query<{ status: string; outcome: string | null }>(
      'SELECT status, outcome FROM applications WHERE id = $1',
      [id],
    )
  ).rows[0];
}
async function ledgerOf(applicationId: string, bucket = 'spent') {
  return (
    await h.db.query<{ bucket: string; amount: string }>(
      'SELECT bucket, amount FROM budget_ledger WHERE application_id = $1 AND bucket = $2',
      [applicationId, bucket],
    )
  ).rows;
}
async function alertsOf(kind: string, projectId: string) {
  return (
    await h.db.query<{ subject_id: string; details: Record<string, unknown> }>(
      'SELECT subject_id, details FROM alerts WHERE kind = $1 AND project_id = $2',
      [kind, projectId],
    )
  ).rows;
}
/** The audit entries of an action about the project, oldest first. */
async function auditOf(action: string, projectId: string) {
  return (
    await h.db.query<{ new: Record<string, unknown>; reason: string | null }>(
      `SELECT new, reason FROM audit_log
        WHERE action = $1 AND new->>'projectId' = $2 ORDER BY created_at, id`,
      [action, projectId],
    )
  ).rows;
}

describe('the stock account', () => {
  it('adds up the rounds and the rows of each volunteer and of the project', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 10);
    // the second round arrived one package short, lost on the way
    await dispatch(p, world.users.general, 5, 4);
    await dispatch(p, world.users.rangpurVolunteer, 3);
    const volunteer = await as(world.users.general);
    expect((await row(volunteer, await waiting(p), { outcome: 'distributed' })).status).toBe(200);
    expect((await row(volunteer, await waiting(p), { outcome: 'distributed' })).status).toBe(200);
    expect(
      (
        await row(volunteer, await waiting(p), {
          outcome: 'damaged',
          reason: 'বৃষ্টিতে ভিজে নষ্ট',
          photoCount: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (await row(volunteer, await waiting(p), { outcome: 'shortage', reason: 'চাল শেষ' })).status,
    ).toBe(200);

    const res = await stockOf(await as(world.users.pm), p.id);
    expect(res.status).toBe(200);
    const generalId = await volunteerOf(world.users.general);
    const dhaka = res.body.data.volunteers.find(
      (v: { volunteerId: string }) => v.volunteerId === generalId,
    );
    expect(dhaka).toMatchObject({
      sent: 15,
      received: 14,
      distributed: 2,
      remaining: 0,
      damaged: 2,
      shortage: 1,
      difference: 11,
      balanced: false,
      remainder: null,
    });
    expect(res.body.data.total).toMatchObject({
      sent: 18,
      received: 17,
      distributed: 2,
      remaining: 0,
      damaged: 2,
      shortage: 1,
      difference: 14,
      balanced: false,
    });

    // the volunteer reads the own account only
    const own = await ownStock(volunteer, p.id);
    expect(own.status).toBe(200);
    expect(own.body.data).toMatchObject({ sent: 15, distributed: 2, damaged: 2, shortage: 1 });
    // an RPM of another region sees the project's volunteers of that region only
    const rangpur = await stockOf(await as(world.users.rpmRangpur), p.id);
    expect(rangpur.status).toBe(200);
    expect(rangpur.body.data.volunteers).toHaveLength(1);
    expect(rangpur.body.data.total).toMatchObject({ sent: 3, received: 3 });
    // Finance reads the account
    expect((await stockOf(await as(finance), p.id)).status).toBe(200);
  });

  it('takes the remaining figure until the office verifies it, and audits both', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 4);
    const volunteer = await as(world.users.general);
    const volunteerId = await volunteerOf(world.users.general);
    expect((await row(volunteer, await waiting(p), { outcome: 'distributed' })).status).toBe(200);

    // a figure above zero says what was done with it
    const noNote = await remaining(volunteer, p.id, { quantity: 3 });
    expect(noNote.status).toBe(422);
    const first = await remaining(volunteer, p.id, { quantity: 2, note: 'অফিসে ফেরত' });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      remaining: 2,
      difference: 1,
      balanced: false,
      remainder: { quantity: 2, note: 'অফিসে ফেরত', verifiedAt: null },
    });
    // a change carries the version it read
    expect((await remaining(volunteer, p.id, { quantity: 3, note: 'অফিসে ফেরত' })).status).toBe(
      412,
    );
    const second = await remaining(
      volunteer,
      p.id,
      { quantity: 3, note: 'অফিসে ফেরত' },
      first.headers.etag,
    );
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({ remaining: 3, balanced: true });

    // the volunteer, Finance and an RPM of another region do not verify it
    expect((await verify(volunteer, p.id, volunteerId, second.headers.etag)).status).toBe(403);
    expect((await verify(await as(finance), p.id, volunteerId, second.headers.etag)).status).toBe(
      403,
    );
    expect(
      (await verify(await as(world.users.rpmRangpur), p.id, volunteerId, second.headers.etag))
        .status,
    ).toBe(403);
    const rpm = await as(world.users.rpmDhaka);
    expect((await verify(rpm, p.id, volunteerId)).status).toBe(412);
    // a row written after the office read the account makes that reading stale
    await dispatch(p, world.users.general, 1);
    expect((await row(volunteer, await waiting(p), { outcome: 'distributed' })).status).toBe(200);
    expect((await verify(rpm, p.id, volunteerId, second.headers.etag)).status).toBe(412);
    const fresh = await ownStock(volunteer, p.id);
    expect(fresh.headers.etag).not.toBe(second.headers.etag);
    // the office reads the same version from its own list of the project's accounts
    const listed = (await stockOf(rpm, p.id)).body.data.volunteers.find(
      (v: { volunteerId: string }) => v.volunteerId === volunteerId,
    );
    expect(listed.remainder.version).toBe(fresh.headers.etag);
    const verified = await verify(rpm, p.id, volunteerId, listed.remainder.version);
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({
      remaining: 3,
      balanced: true,
      remainder: { quantity: 3, verifiedAt: expect.any(String) },
    });
    const [report, change] = await auditOf('stock.remainder_reported', p.id);
    expect(report?.new).toMatchObject({ volunteerId, quantity: 2 });
    expect(change?.new).toMatchObject({ volunteerId, quantity: 3 });
    const [audit] = await auditOf('stock.remainder_verified', p.id);
    expect(audit?.new).toMatchObject({
      volunteerId,
      sent: 5,
      distributed: 2,
      remaining: 3,
      damaged: 0,
      difference: 0,
    });

    // a verified figure is settled: the volunteer no longer changes it, and nothing is verified twice
    const after = await ownStock(volunteer, p.id);
    expect(
      (await remaining(volunteer, p.id, { quantity: 1, note: 'ভুল' }, after.headers.etag)).status,
    ).toBe(409);
    expect((await verify(rpm, p.id, volunteerId, after.headers.etag)).status).toBe(409);
    // and the packages it names are no longer in the volunteer's hands
    const late = await row(volunteer, await waiting(p), { outcome: 'distributed' });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('distribution.no_package_in_hand');
  });

  it('keeps the own account to a volunteer at work on the project', async () => {
    const p = await distributionProject();
    expect((await api().get(`/api/v1/me/projects/${p.id}/stock`)).status).toBe(401);
    // an official holds no own account; a volunteer reaches only a project they work on
    expect((await ownStock(await as(world.users.rpmDhaka), p.id)).status).toBe(403);
    const volunteer = await as(world.users.general);
    expect((await ownStock(volunteer, world.b1.id)).status).toBe(404);
    expect((await remaining(volunteer, world.b1.id, { quantity: 0 })).status).toBe(404);
  });

  it('keeps the project account from a volunteer, the Finance Team and an official away from it', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 4);
    const projectStock = async (userId: string) =>
      api()
        .get(`/api/v1/projects/${p.id}/stock`)
        .set(bearer(await as(userId)));
    expect((await projectStock(world.users.general)).status).toBe(403);
    expect((await projectStock(world.users.outsider)).status).toBe(404);
    // the Finance Team reports and verifies no remaining figure
    const fin = await as(finance);
    expect((await remaining(fin, p.id, { quantity: 0 })).status).toBe(403);
    const volunteerId = await volunteerOf(world.users.general);
    expect((await verify(fin, p.id, volunteerId, '"x"')).status).toBe(403);
    expect((await verify(await as(world.users.outsider), p.id, volunteerId, '"x"')).status).toBe(
      404,
    );
  });

  it('verifies nothing the volunteer has not reported', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 2);
    const res = await verify(
      await as(world.users.rpmDhaka),
      p.id,
      await volunteerOf(world.users.general),
      '"x"',
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('stock.no_remainder');
  });
});

describe('a stock account the database cannot read in time', () => {
  it('answers server.busy when the stock table stays locked past the list time limit', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 4);
    const pm = await as(world.users.pm);
    // another connection holds the table, as a heavy write or a loaded machine would
    await h.db.query('BEGIN');
    await h.db.query('LOCK TABLE stock_movements IN ACCESS EXCLUSIVE MODE');
    // the lock goes in any case, so a read that waits for it still ends
    const release = setTimeout(() => void h.db.query('ROLLBACK'), 9_000);
    try {
      const res = await stockOf(pm, p.id);
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('server.busy');
    } finally {
      clearTimeout(release);
      await h.db.query('ROLLBACK');
    }
    expect((await stockOf(pm, p.id)).status).toBe(200);
  }, 20_000);
});

describe('a stock verification on a single database connection', () => {
  it('verifies the figure without asking the pool for a second connection', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 2);
    const volunteer = await as(world.users.general);
    expect((await remaining(volunteer, p.id, { quantity: 2, note: 'অফিসে ফেরত' })).status).toBe(
      200,
    );
    const version = (await ownStock(volunteer, p.id)).headers.etag!;
    const rpm = await as(world.users.rpmDhaka);
    // the same database, served by an API whose pool holds one connection
    const container = createContainer(
      testEnv({ DATABASE_URL: h.container.env.DATABASE_URL, DATABASE_POOL_MAX: '1' }),
      { overrides: { clock: h.clock, rateLimitStore: () => new MemoryStore() } },
    );
    const server = createServer(withAppOrigin(createApp(container).app, container.env.APP_ORIGIN));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const res = await request(server)
        .post(`/api/v1/projects/${p.id}/stock/${await volunteerOf(world.users.general)}/verify`)
        .set(bearer(rpm))
        .set('If-Match', version)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.data.remainder.verifiedAt).toEqual(expect.any(String));
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await closeContainer(container);
    }
  }, 30_000);
});

describe('the close of a distribution project', () => {
  it('closes a balanced project and settles its applications', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 4);
    const volunteer = await as(world.users.general);
    const given = await waiting(p);
    const part = await waiting(p);
    const later = await waiting(p);
    const untouched = await waiting(p);
    expect((await row(volunteer, given, { outcome: 'distributed' })).status).toBe(200);
    expect(
      (
        await row(volunteer, part, {
          outcome: 'partial',
          items: [
            { code: 'rice', received: true },
            { code: 'oil', received: false },
          ],
        })
      ).status,
    ).toBe(200);
    expect(
      (await row(volunteer, later, { outcome: 'later', laterDate: '2026-11-25' })).status,
    ).toBe(200);
    const own = await ownStock(volunteer, p.id);
    const reported = await remaining(
      volunteer,
      p.id,
      { quantity: 2, note: 'অফিসে ফেরত' },
      own.headers.etag,
    );
    expect(reported.status).toBe(200);
    // the office verifies the figure, so the close counts it
    expect(
      (
        await verify(
          await as(world.users.rpmDhaka),
          p.id,
          await volunteerOf(world.users.general),
          reported.headers.etag,
        )
      ).status,
    ).toBe(200);

    const pm = await as(world.users.pm);
    expect((await startClosing(pm, p.id)).status).toBe(200);
    const res = await close(pm, p.id);
    expect(res.status).toBe(200);
    // a package given keeps its outcome and posts its cost, though its photo never came
    expect(await applicationOf(given)).toEqual({ status: 'closed', outcome: 'distributed' });
    expect(await applicationOf(part)).toEqual({ status: 'closed', outcome: 'partial' });
    expect(await ledgerOf(given)).toEqual([{ bucket: 'spent', amount: '900.00' }]);
    expect(await ledgerOf(part)).toEqual([{ bucket: 'spent', amount: '900.00' }]);
    // nothing given, nothing posted
    expect(await applicationOf(later)).toEqual({ status: 'closed', outcome: 'not_distributed' });
    expect(await applicationOf(untouched)).toEqual({
      status: 'closed',
      outcome: 'not_distributed',
    });
    expect(await ledgerOf(later)).toEqual([]);
    expect(await ledgerOf(untouched)).toEqual([]);
    // the packages given keep their approval in the budget, the others give it back
    const approved = async (id: string) =>
      (await ledgerOf(id, 'approved')).reduce((sum, r) => sum + Number(r.amount), 0);
    expect(await approved(given)).toBe(900);
    expect(await approved(part)).toBe(900);
    expect(await approved(later)).toBe(0);
    expect(await approved(untouched)).toBe(0);
    // one alert for the packages given without their photos, told to Monitoring and the PM
    const missing = await alertsOf('distribution_without_photo', p.id);
    expect(missing).toHaveLength(1);
    expect(missing[0]?.details).toMatchObject({ applications: 2 });
    expect(await alertsOf('stock_unbalanced', p.id)).toEqual([]);
    expect(
      (await notificationsOf(h.db, 'distribution_without_photo', world.users.monitoring)).length,
    ).toBeGreaterThan(0);
  });

  it('refuses an unbalanced close until the PM gives the reason, and alerts once', async () => {
    const p = await distributionProject();
    await dispatch(p, world.users.general, 3);
    const volunteer = await as(world.users.general);
    expect((await row(volunteer, await waiting(p), { outcome: 'distributed' })).status).toBe(200);
    // a figure the volunteer alone wrote balances nothing until the office verifies it
    expect((await remaining(volunteer, p.id, { quantity: 2, note: 'হাতে আছে' })).status).toBe(200);
    const pm = await as(world.users.pm);
    expect((await startClosing(pm, p.id)).status).toBe(200);

    const refused = await close(pm, p.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('stock.unbalanced');
    expect(refused.body.error.message).toContain('2');

    const closed = await close(pm, p.id, { stockDifferenceReason: 'দুটি প্যাকেজের হিসাব মেলেনি' });
    expect(closed.status).toBe(200);
    const [audit] = await auditOf('stock.difference_accepted', p.id);
    expect(audit).toMatchObject({
      reason: 'দুটি প্যাকেজের হিসাব মেলেনি',
      new: {
        sent: 3,
        distributed: 1,
        remaining: 0,
        damaged: 0,
        unverifiedRemaining: 2,
        difference: 2,
      },
    });
    expect(await alertsOf('stock_unbalanced', p.id)).toHaveLength(1);
    expect(await notificationsOf(h.db, 'stock_unbalanced', world.users.monitoring)).toHaveLength(1);
    // the PM closed it, and nobody is told of their own act
    expect(await notificationsOf(h.db, 'stock_unbalanced', world.users.pm)).toEqual([]);

    // a reopen and a second close with the reason leave the open alert as it is
    const reopen = await api()
      .post(`/api/v1/projects/${p.id}/reopen`)
      .set(bearer(pm))
      .set('If-Match', await projectEtag(pm, p.id))
      .send({ reason: 'আরও কাজ' });
    expect(reopen.status).toBe(200);
    expect((await startClosing(pm, p.id)).status).toBe(200);
    expect(
      (await close(pm, p.id, { stockDifferenceReason: 'দুটি প্যাকেজের হিসাব মেলেনি' })).status,
    ).toBe(200);
    expect(await alertsOf('stock_unbalanced', p.id)).toHaveLength(1);
    expect(await auditOf('stock.difference_accepted', p.id)).toHaveLength(2);
  });
});
