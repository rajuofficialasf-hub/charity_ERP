import { randomUUID } from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DeliveryError,
  type EmailAdapter,
  type EmailMessage,
  StubSmsAdapter,
} from '../../src/notifications/adapters.js';
import { NotificationDelivery } from '../../src/notifications/delivery.js';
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

// The pre-notification of a Qurbani session: one press tells the donors of the chosen animals by
// email and by SMS through the adapter, with a status per donor, channel and animal.
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();
let first: string;
let second: string;
const api = () => request(h.server());
const as = (userId: string) => login(h, accounts.get(userId)!);
const quiet = pino({ level: 'silent' });

async function volunteerId(userId: string) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM volunteers WHERE user_id = $1`,
    [userId],
  );
  return rows[0]!.id;
}

async function takePart(projectId: string, userId: string) {
  await h.db.query(
    `INSERT INTO project_volunteers (id, project_id, volunteer_id, region_location_id, permission_set,
                                     assigned_by, consent_status)
     VALUES ($1, $2, $3, $4, 'application_distribution', $5, 'accepted')`,
    [
      randomUUID(),
      projectId,
      await volunteerId(userId),
      world.dhaka.division,
      world.users.rpmDhaka,
    ],
  );
}

let order = 0;
async function donor(
  projectId: string,
  contact: { email?: string; mobile?: string },
  cowShares: number,
  goats = 0,
) {
  order += 1;
  const id = randomUUID();
  await h.db.query(
    `INSERT INTO donors (id, project_id, source, name, email, mobile, amount, cow_shares, goat_count,
                         approval_status, created_at)
     VALUES ($1, $2, 'manual', $3, $4, $5, 14000, $6, $7, 'approved',
             now() + make_interval(secs => $8))`,
    [
      id,
      projectId,
      `Donor ${order}`,
      contact.email ?? null,
      contact.mobile ?? null,
      cowShares,
      goats,
      order,
    ],
  );
  return id;
}

const place = async (projectId: string) =>
  expect(
    (
      await api()
        .post(`/api/v1/projects/${projectId}/animal-placement`)
        .set(bearer(await as(world.users.rpmDhaka)))
        .set('Idempotency-Key', randomUUID())
        .send({})
    ).status,
  ).toBe(200);

const spot = () => ({
  districtId: world.dhaka.district,
  upazilaId: world.dhaka.upazila,
  unionId: world.dhaka.union,
});

/**
 * A session whose cow 1 holds two donors with an email (the first also with a mobile) and whose
 * goat 1 belongs to a donor with neither; both are given to the first volunteer. Goat 2 is not given.
 */
async function session() {
  const { id } = await f.project(h.db, { status: 'active' });
  await h.db.query(
    `INSERT INTO project_areas (id, project_id, location_id, rpm_user_id) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), id, world.dhaka.division, world.users.rpmDhaka],
  );
  await h.db.query(
    `INSERT INTO project_components (id, project_id, component_key, enabled, settings)
     VALUES ($1, $2, 'donors_animals', true, '{}')`,
    [randomUUID(), id],
  );
  await takePart(id, first);
  await takePart(id, second);
  const withBoth = await donor(id, { email: `a${order}@example.org`, mobile: '01711000001' }, 4);
  const withEmail = await donor(id, { email: `b${order}@example.org` }, 3);
  const without = await donor(id, {}, 0, 1);
  await donor(id, {}, 0, 1);
  await place(id);
  const cow = await animal(id, 'cow', 1);
  const goat = await animal(id, 'goat', 1);
  const given = await api()
    .put(`/api/v1/projects/${id}/volunteers/${first}/animals`)
    .set(bearer(await as(world.users.rpmDhaka)))
    .send({ animalIds: [cow, goat], spot: spot() });
  expect(given.status).toBe(200);
  return { projectId: id, cow, goat, withBoth, withEmail, without };
}

async function animal(projectId: string, type: string, number: number) {
  const { rows } = await h.db.query<{ id: string }>(
    `SELECT id FROM animals WHERE project_id = $1 AND type = $2 AND number = $3`,
    [projectId, type, number],
  );
  return rows[0]!.id;
}

const send = (s: Session, projectId: string, animalIds: string[], key = randomUUID()) =>
  api()
    .post(`/api/v1/projects/${projectId}/donor-messages`)
    .set(bearer(s))
    .set('Idempotency-Key', key)
    .send({ kind: 'pre_notification', animalIds });

interface MessageRow {
  id: string;
  donor_id: string;
  channel: string;
  status: string;
  outbound_message_id: string | null;
}
const messagesOf = async (animalId: string) =>
  (
    await h.db.query<MessageRow>(
      `SELECT id, donor_id, channel, status, outbound_message_id FROM donor_messages
       WHERE animal_id = $1 ORDER BY donor_id, channel`,
      [animalId],
    )
  ).rows;

/** A delivery whose emails land in a list, and whose SMS is the stub. */
function delivery(email: EmailAdapter) {
  const c = h.container;
  return new NotificationDelivery(
    c.prisma,
    email,
    new StubSmsAdapter('dry_run', quiet),
    c.jobs,
    c.notifications,
    c.clock,
    quiet,
    600,
  );
}
const recording = () => {
  const sent: EmailMessage[] = [];
  return {
    sent,
    adapter: {
      send: async (m: EmailMessage) => (sent.push(m), { providerMessageId: randomUUID() }),
    },
  };
};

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
  first = await make('volunteer')('volunteer_general');
  second = await make('volunteer')('volunteer_general');
  for (const userId of [first, second]) await f.volunteer(h.db, world.dhaka, userId);
});

afterAll(async () => {
  await h.close();
});

describe('sending the pre-notification', () => {
  it('queues an email and an SMS per donor with an address, marks the rest, and tells the animals', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const res = await send(rpm, s.projectId, [s.cow, s.goat]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ animals: 2, queued: 3, noAddress: 1 });

    const cow = await messagesOf(s.cow);
    const byDonor = (donorId: string) => cow.filter((m) => m.donor_id === donorId);
    expect(byDonor(s.withBoth).map((m) => [m.channel, m.status])).toEqual([
      ['email', 'queued'],
      ['sms', 'queued'],
    ]);
    expect(byDonor(s.withEmail).map((m) => [m.channel, m.status])).toEqual([['email', 'queued']]);
    expect((await messagesOf(s.goat)).map((m) => [m.status, m.outbound_message_id])).toEqual([
      ['no_address', null],
    ]);
    const { rows: states } = await h.db.query<{ flow_state: string }>(
      `SELECT DISTINCT flow_state FROM animals WHERE id = ANY($1::uuid[])`,
      [[s.cow, s.goat]],
    );
    expect(states).toEqual([{ flow_state: 'notified' }]);
    const { rows: audits } = await h.db.query(
      `SELECT new FROM audit_log WHERE action = 'donor.message.send' AND entity_id = $1`,
      [s.projectId],
    );
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain('example.org');

    // the delivery: the email names the volunteer and the department, never the volunteer's mobile
    const mail = recording();
    const deliver = delivery(mail.adapter);
    for (const m of cow) await deliver.deliver({ messageId: m.outbound_message_id! });
    expect(mail.sent).toHaveLength(2);
    const { rows: people } = await h.db.query<{ display_name: string; mobile: string }>(
      `SELECT display_name, mobile FROM users WHERE id = $1`,
      [first],
    );
    const text = mail.sent.find((m) => m.to.startsWith('a'))!.text;
    expect(text).toContain(people[0]!.display_name);
    expect(text).not.toContain(people[0]!.mobile);
    expect(text).toContain('01700000000');
    expect(text).toContain('Donor 1');
    expect((await messagesOf(s.cow)).map((m) => [m.channel, m.status])).toEqual(
      expect.arrayContaining([
        ['email', 'sent'],
        ['sms', 'dry_run'],
        ['email', 'sent'],
      ]),
    );

    // the same press again sends nothing twice
    const key = randomUUID();
    const other = await session();
    expect((await send(rpm, other.projectId, [other.cow], key)).status).toBe(200);
    const replay = await send(rpm, other.projectId, [other.cow], key);
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(await messagesOf(other.cow)).toHaveLength(3);
  });

  it('refuses an animal not given, one already told, and one of another session', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    const free = await send(rpm, s.projectId, [s.cow, await animal(s.projectId, 'goat', 2)]);
    expect(free.status).toBe(409);
    expect(free.body.error.code).toBe('qurbani.not_allocated');
    expect(await messagesOf(s.cow)).toEqual([]);

    const other = await session();
    const foreign = await send(rpm, s.projectId, [s.cow, other.cow]);
    expect(foreign.status).toBe(422);
    expect(foreign.body.error.code).toBe('qurbani.animal_outside');
    expect(await messagesOf(s.cow)).toEqual([]);

    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const again = await send(rpm, s.projectId, [s.cow]);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('qurbani.already_notified');
  });

  it('tells no donor of an animal whose volunteer stopped working on the session or was blocked', async () => {
    const rpm = await as(world.users.rpmDhaka);
    const ended = await session();
    await h.db.query(
      `UPDATE project_volunteers SET ended_at = now()
        WHERE project_id = $1 AND volunteer_id = $2`,
      [ended.projectId, await volunteerId(first)],
    );
    const stopped = await send(rpm, ended.projectId, [ended.cow]);
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(409);
    expect(stopped.body.error.code).toBe('qurbani.volunteer_unfit');
    expect(await messagesOf(ended.cow)).toEqual([]);

    const s = await session();
    const block = randomUUID();
    await h.db.query(
      `INSERT INTO blocklist (id, subject_type, subject_id, reason, blocked_by) VALUES ($1, 'volunteer', $2, 'test', $3)`,
      [block, await volunteerId(first), world.users.rpmDhaka],
    );
    const blocked = await send(rpm, s.projectId, [s.cow]);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('qurbani.volunteer_unfit');
    await h.db.query('DELETE FROM blocklist WHERE id = $1', [block]);
    await h.db.query("UPDATE users SET state = 'active' WHERE id = $1", [first]);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
  });

  it('waits for a placement press under way, so a press never fills a cow being told', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    // the press's lock, held as a press holds it while it places
    await h.db.query('BEGIN');
    await h.db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `donors:${s.projectId}`,
    ]);
    let done = false;
    const pending = send(rpm, s.projectId, [s.cow]).then((res) => {
      done = true;
      return res;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(done).toBe(false);
    await h.db.query('COMMIT');
    expect((await pending).status).toBe(200);
  });

  it('is refused to a volunteer and to an official of another region', async () => {
    const s = await session();
    expect((await send(await as(first), s.projectId, [s.cow])).status).toBe(403);
    expect((await send(await as(world.users.rpmRangpur), s.projectId, [s.cow])).status).toBe(404);
    expect(await messagesOf(s.cow)).toEqual([]);
  });

  it('sends again on the same rows with the new volunteer after a change of volunteer', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const before = await messagesOf(s.cow);
    expect(
      (
        await api()
          .post(`/api/v1/animals/${s.cow}/deallocate`)
          .set(bearer(rpm))
          .send({ reason: 'the volunteer fell ill' })
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .put(`/api/v1/projects/${s.projectId}/volunteers/${second}/animals`)
          .set(bearer(rpm))
          .send({ animalIds: [s.cow], spot: spot() })
      ).status,
    ).toBe(200);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);

    const after = await messagesOf(s.cow);
    expect(after.map((m) => m.id)).toEqual(before.map((m) => m.id));
    expect(after.every((m, i) => m.outbound_message_id !== before[i]!.outbound_message_id)).toBe(
      true,
    );
    const { rows } = await h.db.query<{ params: { volunteer_name: string } }>(
      `SELECT params FROM outbound_messages WHERE id = $1`,
      [after[0]!.outbound_message_id],
    );
    const { rows: names } = await h.db.query<{ display_name: string }>(
      `SELECT display_name FROM users WHERE id = $1`,
      [second],
    );
    expect(rows[0]!.params.volunteer_name).toBe(names[0]!.display_name);
  });
});

describe('a cancel after the press', () => {
  it('stops the messages still on their way and none of them can be sent again', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const before = await messagesOf(s.cow);
    expect(
      (
        await api()
          .post(`/api/v1/animals/${s.cow}/deallocate`)
          .set(bearer(rpm))
          .send({ reason: 'the volunteer fell ill' })
      ).status,
    ).toBe(200);
    const { rows } = await h.db.query<{ status: string }>(
      `SELECT DISTINCT status FROM outbound_messages WHERE id = ANY($1::uuid[])`,
      [before.map((m) => m.outbound_message_id)],
    );
    expect(rows).toEqual([{ status: 'suppressed' }]);
    const mail = recording();
    for (const m of before)
      await delivery(mail.adapter).deliver({ messageId: m.outbound_message_id! });
    expect(mail.sent).toEqual([]);
    const after = await messagesOf(s.cow);
    expect(after.map((m) => [m.status, m.outbound_message_id])).toEqual(
      before.map(() => ['queued', null]),
    );
    const resend = await api()
      .post(`/api/v1/donor-messages/${after[0]!.id}/resend`)
      .set(bearer(rpm))
      .send({});
    expect(resend.status).toBe(409);
  });
});

describe('a message that failed', () => {
  it('tells the session’s officials and can be sent again once', async () => {
    const s = await session();
    const rpm = await as(world.users.rpmDhaka);
    expect((await send(rpm, s.projectId, [s.cow])).status).toBe(200);
    const email = (await messagesOf(s.cow)).find(
      (m) => m.donor_id === s.withEmail && m.channel === 'email',
    )!;
    const broken = delivery({
      send: async () => {
        throw new DeliveryError('permanent', 'mailbox unavailable');
      },
    });
    expect(await broken.deliver({ messageId: email.outbound_message_id! })).toBe('failed');
    expect((await messagesOf(s.cow)).find((m) => m.id === email.id)!.status).toBe('failed');
    const { rows: notices } = await h.db.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template_key = 'donor_message_failed'`,
      [world.users.rpmDhaka],
    );
    expect(notices).toHaveLength(1);

    const listed = await api()
      .get(`/api/v1/projects/${s.projectId}/donors`)
      .query({ limit: 100 })
      .set(bearer(rpm));
    expect(listed.status).toBe(200);
    const shown = listed.body.data
      .flatMap((d: { messages: { id: string; status: string }[] }) => d.messages)
      .find((m: { id: string }) => m.id === email.id);
    expect(shown).toMatchObject({ status: 'failed' });
    const resend = (who: Session) =>
      api().post(`/api/v1/donor-messages/${email.id}/resend`).set(bearer(who)).send({});
    expect((await resend(await as(world.users.rpmRangpur))).status).toBe(404);
    const again = await resend(rpm);
    expect(again.status).toBe(200);
    const row = (await messagesOf(s.cow)).find((m) => m.id === email.id)!;
    expect(row.status).toBe('queued');
    expect(row.outbound_message_id).not.toBe(email.outbound_message_id);
    const { rows: audits } = await h.db.query(
      `SELECT 1 FROM audit_log WHERE action = 'donor.message.resend' AND entity_id = $1`,
      [email.id],
    );
    expect(audits).toHaveLength(1);

    const twice = await resend(rpm);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('qurbani.message_not_failed');
  });
});
