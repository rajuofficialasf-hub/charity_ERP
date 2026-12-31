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

// Packages sent to a volunteer of a distribution project, and the volunteer's receipt of them.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let finance: string;
let stranger: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);

const COURIER = { name: 'সুন্দরবন কুরিয়ার', address: 'মিরপুর ১০, ঢাকা' };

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
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'dispatch_receive', true, '{}')`,
    [randomUUID(), world.a1.id],
  );
  finance = await make('staff')('finance_team');
  // a volunteer of the Dhaka region who is not on the project
  stranger = await make('volunteer')('volunteer_general');
  await f.volunteer(h.db, world.dhaka, stranger);
  // the Dhaka volunteer keeps a courier address on the profile
  await h.db.query('UPDATE volunteers SET courier_address = $1 WHERE user_id = $2', [
    JSON.stringify(COURIER),
    world.users.general,
  ]);
});
afterAll(async () => h.close());

const volunteerOf = async (userId: string) =>
  (await h.db.query<{ id: string }>('SELECT id FROM volunteers WHERE user_id = $1', [userId]))
    .rows[0]!.id;

const dispatch = (s: Session, projectId: string, body: object, key = randomUUID()) =>
  api()
    .post(`/api/v1/projects/${projectId}/dispatches`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send(body);
const receive = (s: Session, dispatchId: string, body: object, key = randomUUID()) =>
  api()
    .post(`/api/v1/dispatches/${dispatchId}/receive`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send(body);

async function movements(projectId: string, volunteerId: string) {
  const { rows } = await h.db.query<{ kind: string; total: number }>(
    `SELECT kind, sum(quantity)::int AS total FROM stock_movements
      WHERE project_id = $1 AND volunteer_id = $2 GROUP BY kind ORDER BY kind`,
    [projectId, volunteerId],
  );
  return Object.fromEntries(rows.map((r) => [r.kind, r.total]));
}

describe('a dispatch and its receipt', () => {
  it('sends packages in rounds, tells the volunteer, and takes the receipt with the shortfall', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const volunteerId = await volunteerOf(world.users.general);
    const first = await dispatch(rpm, world.a1.id, {
      volunteerId,
      quantity: 50,
      dispatchedOn: '2026-11-10',
    });
    expect(first.status).toBe(201);
    // without an address of its own the dispatch takes the one on the profile
    expect(first.body.data).toMatchObject({
      volunteerId,
      quantity: 50,
      dispatchedOn: '2026-11-10',
      courierAddress: COURIER,
      receipt: null,
    });
    const told = await notificationsOf(h.db, 'package_sent', world.users.general);
    expect(told).toHaveLength(1);
    expect(told[0]!.params).toMatchObject({ projectId: world.a1.id });

    const typed = { name: 'এসএ পরিবহন', address: 'সাভার বাসস্ট্যান্ড' };
    const second = await dispatch(rpm, world.a1.id, {
      volunteerId,
      quantity: 20,
      dispatchedOn: '2026-11-12',
      courierAddress: typed,
    });
    expect(second.status).toBe(201);
    expect(second.body.data.courierAddress).toEqual(typed);
    expect(await movements(world.a1.id, volunteerId)).toEqual({ sent: 70 });

    // the office's list shows both rounds
    const listed = await api().get(`/api/v1/projects/${world.a1.id}/dispatches`).set(bearer(rpm));
    expect(listed.status).toBe(200);
    expect(listed.body.data.map((d: { id: string }) => d.id)).toEqual(
      expect.arrayContaining([first.body.data.id, second.body.data.id]),
    );

    const volunteer = await as(world.users.general);
    const own = await api()
      .get(`/api/v1/me/projects/${world.a1.id}/dispatches`)
      .set(bearer(volunteer));
    expect(own.status).toBe(200);
    expect(own.body.data.map((d: { id: string }) => d.id)).toEqual(
      expect.arrayContaining([first.body.data.id, second.body.data.id]),
    );

    const receipt = { receivedQuantity: 48, receivedOn: '2026-11-11', plannedOn: '2026-11-15' };
    const noReason = await receive(volunteer, first.body.data.id, receipt);
    expect(noReason.status).toBe(422);
    const key = randomUUID();
    const confirmed = await receive(
      volunteer,
      first.body.data.id,
      { ...receipt, shortfallReason: 'পথে দুটো ভিজে নষ্ট' },
      key,
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.receipt).toMatchObject({
      receivedQuantity: 48,
      receivedOn: '2026-11-11',
      plannedOn: '2026-11-15',
      shortfallReason: 'পথে দুটো ভিজে নষ্ট',
    });
    // the area's RPM, who sent the packages here, hears of the receipt once
    expect(await notificationsOf(h.db, 'package_received', world.users.rpmDhaka)).toHaveLength(1);
    // the gap counts as damaged in transit
    expect(await movements(world.a1.id, volunteerId)).toEqual({
      damaged: 2,
      received: 48,
      sent: 70,
    });
    // a replay answers the first result and writes nothing
    const replay = await receive(
      volunteer,
      first.body.data.id,
      { ...receipt, shortfallReason: 'পথে দুটো ভিজে নষ্ট' },
      key,
    );
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
    const again = await receive(volunteer, first.body.data.id, {
      ...receipt,
      receivedQuantity: 50,
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('stock.already_received');
    expect(await movements(world.a1.id, volunteerId)).toEqual({
      damaged: 2,
      received: 48,
      sent: 70,
    });

    const audits = await h.db.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY created_at`,
      [first.body.data.id],
    );
    expect(audits.rows.map((r) => r.action)).toEqual(['stock.dispatched', 'stock.received']);
  });

  it('answers a repeated dispatch with the first one and sends nothing more', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const volunteerId = await volunteerOf(world.users.daee);
    const key = randomUUID();
    const body = { volunteerId, quantity: 5, dispatchedOn: '2026-11-10', courierAddress: COURIER };
    const made = await dispatch(rpm, world.a1.id, body, key);
    expect(made.status).toBe(201);
    const replay = await dispatch(rpm, world.a1.id, body, key);
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(made.body.data.id);
    expect(await movements(world.a1.id, volunteerId)).toEqual({ sent: 5 });
  });

  it('needs a courier address when the profile has none', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const res = await dispatch(rpm, world.a1.id, {
      volunteerId: await volunteerOf(world.users.daee),
      quantity: 5,
      dispatchedOn: '2026-11-10',
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body.error.details)).toContain('courierAddress');
  });
});

describe('who may send and confirm', () => {
  it('keeps an official to the volunteers of their own area', async () => {
    const dhakaVolunteer = await volunteerOf(world.users.general);
    const rangpurVolunteer = await volunteerOf(world.users.rangpurVolunteer);
    const body = (volunteerId: string) => ({
      volunteerId,
      quantity: 10,
      dispatchedOn: '2026-11-10',
      courierAddress: COURIER,
    });
    // the Rangpur RPM works on the project, but not where this volunteer works
    const rangpur = await as(world.users.rpmRangpur);
    expect((await dispatch(rangpur, world.a1.id, body(dhakaVolunteer))).status).toBe(403);
    // the Dhaka executive reaches the project, not the Rangpur volunteer on it
    const executive = await as(world.users.executive);
    expect((await dispatch(executive, world.a1.id, body(rangpurVolunteer))).status).toBe(403);
    expect((await dispatch(executive, world.a1.id, body(dhakaVolunteer))).status).toBe(201);
    // a volunteer sends nothing
    const volunteer = await as(world.users.general);
    expect((await dispatch(volunteer, world.a1.id, body(dhakaVolunteer))).status).toBe(403);
  });

  it("lists the dispatches to one volunteer when one is named, still inside the reader's areas", async () => {
    const dhakaVolunteer = await volunteerOf(world.users.general);
    const rangpurVolunteer = await volunteerOf(world.users.rangpurVolunteer);
    const rangpur = await as(world.users.rpmRangpur);
    for (const [sender, volunteerId] of [
      [await as(world.users.rpmDhaka), dhakaVolunteer],
      [rangpur, rangpurVolunteer],
    ] as const)
      expect(
        (
          await dispatch(sender, world.a1.id, {
            volunteerId,
            quantity: 5,
            dispatchedOn: '2026-11-12',
            courierAddress: COURIER,
          })
        ).status,
      ).toBe(201);
    const named = async (s: Session, volunteerId: string, limit = 50) => {
      const res = await api()
        .get(`/api/v1/projects/${world.a1.id}/dispatches?volunteerId=${volunteerId}&limit=${limit}`)
        .set(bearer(s));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.data as { id: string; volunteerId: string }[];
    };
    const theirs = await named(rangpur, rangpurVolunteer);
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.every((d) => d.volunteerId === rangpurVolunteer)).toBe(true);
    // the newest first
    expect((await named(rangpur, rangpurVolunteer, 1)).map((d) => d.id)).toEqual([theirs[0]!.id]);
    // the Dhaka executive naming a Rangpur volunteer still reads nothing of theirs
    expect(await named(await as(world.users.executive), rangpurVolunteer)).toEqual([]);
  });

  it('keeps the dispatches from a volunteer, the Finance Team and an official away from the project', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const dispatchBody = {
      volunteerId: await volunteerOf(world.users.general),
      quantity: 5,
      dispatchedOn: '2026-11-10',
    };
    const sent = await dispatch(rpm, world.a1.id, dispatchBody);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const list = async (userId: string) =>
      api()
        .get(`/api/v1/projects/${world.a1.id}/dispatches`)
        .set(bearer(await as(userId)));
    expect((await list(world.users.general)).status).toBe(403);
    expect((await list(world.users.outsider)).status).toBe(404);
    // the Rangpur RPM works on the project and lists only the dispatches of their own area
    const rangpur = await list(world.users.rpmRangpur);
    expect(rangpur.status).toBe(200);
    expect(rangpur.body.data.map((d: { id: string }) => d.id)).not.toContain(sent.body.data.id);
    // the Finance Team sends and confirms nothing
    const fin = await as(finance);
    expect((await dispatch(fin, world.a1.id, dispatchBody)).status).toBe(403);
    const receipt = { receivedQuantity: 5, receivedOn: '2026-11-11', plannedOn: '2026-11-12' };
    expect((await receive(fin, sent.body.data.id, receipt)).status).toBe(403);
    // a volunteer who is not on the project holds no right to receive, which only an assignment
    // gives, so neither the own list nor the confirmation reads anything
    const outside = await as(stranger);
    const own = await api()
      .get(`/api/v1/me/projects/${world.a1.id}/dispatches`)
      .set(bearer(outside));
    expect(own.status).toBe(403);
    expect((await receive(outside, sent.body.data.id, receipt)).status).toBe(403);
  });

  it('sends only to a volunteer on the project, and only while the project runs', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const elsewhere = await f.volunteer(h.db, world.dhaka, await f.volunteerUser(h.db));
    const notOn = await dispatch(rpm, world.a1.id, {
      volunteerId: elsewhere,
      quantity: 10,
      dispatchedOn: '2026-11-10',
      courierAddress: COURIER,
    });
    expect(notOn.status).toBe(422);
    const body = {
      volunteerId: await volunteerOf(world.users.general),
      quantity: 10,
      dispatchedOn: '2026-11-10',
    };
    for (const status of ['draft', 'closed']) {
      await h.db.query('UPDATE projects SET status = $1 WHERE id = $2', [status, world.a1.id]);
      const refused = await dispatch(rpm, world.a1.id, body);
      expect(refused.status).toBe(409);
    }
    await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [world.a1.id]);
  });

  it('lets only the volunteer the packages went to confirm them', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const sent = await dispatch(rpm, world.a1.id, {
      volunteerId: await volunteerOf(world.users.general),
      quantity: 10,
      dispatchedOn: '2026-11-10',
    });
    const receipt = { receivedQuantity: 10, receivedOn: '2026-11-11', plannedOn: '2026-11-12' };
    const other = await as(world.users.daee);
    expect((await receive(other, sent.body.data.id, receipt)).status).toBe(404);
    const otherList = await api()
      .get(`/api/v1/me/projects/${world.a1.id}/dispatches`)
      .set(bearer(other));
    expect(otherList.body.data.map((d: { id: string }) => d.id)).not.toContain(sent.body.data.id);
    // an official confirms nothing on the volunteer's behalf here
    expect((await receive(rpm, sent.body.data.id, receipt)).status).toBe(403);
    const more = await receive(await as(world.users.general), sent.body.data.id, {
      ...receipt,
      receivedQuantity: 11,
    });
    expect(more.status).toBe(422);
    // the packages arrive neither before they were sent nor after today
    const early = await receive(await as(world.users.general), sent.body.data.id, {
      ...receipt,
      receivedOn: '2026-11-09',
    });
    expect(early.status).toBe(422);
    expect(JSON.stringify(early.body.error.details)).toContain(
      'validation.received_before_dispatch',
    );
    const later = await receive(await as(world.users.general), sent.body.data.id, {
      ...receipt,
      receivedOn: '2099-01-01',
      plannedOn: '2099-01-02',
    });
    expect(later.status).toBe(422);
  });

  it('sends nothing to a volunteer on the blocklist', async () => {
    const volunteerId = await f.volunteer(h.db, world.dhaka, await f.volunteerUser(h.db));
    await h.db.query(
      `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set, assigned_by, consent_status)
       VALUES ($1, $2, $3, $4, 'application_distribution', $5, 'accepted')`,
      [randomUUID(), world.a1.id, volunteerId, world.dhaka.division, world.users.rpmDhaka],
    );
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by) VALUES ($1, 'volunteer', $2, 'test', $3)`,
      [randomUUID(), volunteerId, world.users.rpmDhaka],
    );
    const res = await dispatch(await as(world.users.rpmDhaka), world.a1.id, {
      volunteerId,
      quantity: 10,
      dispatchedOn: '2026-11-10',
      courierAddress: COURIER,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('workflow.guard.volunteer_not_blocked');
    expect(await movements(world.a1.id, volunteerId)).toEqual({});
  });

  it('sends nothing to a volunteer who has not accepted the project rules', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const volunteerId = await volunteerOf(world.users.general);
    await h.db.query(
      `UPDATE project_volunteers SET consent_status = 'pending' WHERE project_id = $1 AND volunteer_id = $2`,
      [world.a1.id, volunteerId],
    );
    const res = await dispatch(rpm, world.a1.id, {
      volunteerId,
      quantity: 10,
      dispatchedOn: '2026-11-10',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('volunteer.not_on_project');
    await h.db.query(
      `UPDATE project_volunteers SET consent_status = 'accepted' WHERE project_id = $1 AND volunteer_id = $2`,
      [world.a1.id, volunteerId],
    );
  });

  it('takes the receipt of packages already sent while the project closes and sends no more', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const sent = await dispatch(rpm, world.a1.id, {
      volunteerId: await volunteerOf(world.users.general),
      quantity: 10,
      dispatchedOn: '2026-11-10',
    });
    expect(sent.status).toBe(201);
    await h.db.query(`UPDATE projects SET status = 'closing' WHERE id = $1`, [world.a1.id]);
    await h.db.query(
      `UPDATE project_components SET enabled = false WHERE project_id = $1 AND component_key = 'dispatch_receive'`,
      [world.a1.id],
    );
    try {
      const more = await dispatch(rpm, world.a1.id, {
        volunteerId: await volunteerOf(world.users.general),
        quantity: 10,
        dispatchedOn: '2026-11-12',
      });
      expect(more.status).toBe(409);
      const confirmed = await receive(await as(world.users.general), sent.body.data.id, {
        receivedQuantity: 10,
        receivedOn: '2026-11-11',
        plannedOn: '2026-11-12',
      });
      expect(confirmed.status).toBe(200);
    } finally {
      await h.db.query(`UPDATE projects SET status = 'active' WHERE id = $1`, [world.a1.id]);
      await h.db.query(
        `UPDATE project_components SET enabled = true WHERE project_id = $1 AND component_key = 'dispatch_receive'`,
        [world.a1.id],
      );
    }
  });
});
