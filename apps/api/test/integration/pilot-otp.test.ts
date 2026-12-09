import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EmailAdapter, EmailMessage } from '../../src/notifications/adapters.js';
import { accessWorld } from './support/access-fixtures.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
} from './support/auth-app.js';
import * as f from './support/fixtures.js';
import { DUMMY_CODE, newContacts } from './support/registration.js';

// The pilot's dummy code (docs/architecture/AUTH.md, "The pilot's dummy OTP"): with an end time
// set, the fixed code serves only the mobile check of a registration; every email code is real and
// a password reset goes to the account's email.
const sent: EmailMessage[] = [];
const email: EmailAdapter = {
  send: async (message) => {
    sent.push(message);
    return { providerMessageId: `e${sent.length}` };
  },
};
/** The new password a reset sets in these tests. */
const NEW_PASSWORD = 'Shapla phul 77';
let h: AuthHarness;
let world: Awaited<ReturnType<typeof accessWorld>>;
const accounts = new Map<string, Account>();

beforeAll(async () => {
  h = await authHarness({
    env: { OTP_PILOT_UNTIL: '2099-01-31T23:59:00+06:00' },
    overrides: { email },
  });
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
});

afterAll(async () => {
  await h.close();
});

const post = (path: string) => request(h.server()).post(`/api/v1${path}`);
/** The six digits of the newest email to an address. */
function codeSentTo(address: string): string {
  const message = sent.filter((m) => m.to === address).at(-1);
  const code = message?.text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error(`no code sent to ${address}`);
  return code;
}

async function startDraft(): Promise<string> {
  const started = await post('/auth/register/start').send({ kind: 'volunteer' }).expect(201);
  return started.body.data.registrationId as string;
}

describe('a registration during the pilot', () => {
  it('checks the mobile with the fixed code and the email with a real one', async () => {
    const contacts = newContacts();
    const registrationId = await startDraft();
    await post('/auth/register/otp/send')
      .send({ registrationId, channel: 'sms', address: contacts.mobile })
      .expect(204);
    await post('/auth/register/otp/verify')
      .send({ registrationId, channel: 'sms', code: DUMMY_CODE })
      .expect(200);
    await post('/auth/register/otp/send')
      .send({ registrationId, channel: 'email', address: contacts.email })
      .expect(204);
    const wrong = await post('/auth/register/otp/verify')
      .send({ registrationId, channel: 'email', code: DUMMY_CODE })
      .expect(422);
    expect(wrong.body.error.code).toBe('otp.invalid');
    const code = codeSentTo(contacts.email);
    expect(code).not.toBe(DUMMY_CODE);
    const verified = await post('/auth/register/otp/verify')
      .send({ registrationId, channel: 'email', code })
      .expect(200);
    expect(verified.body.data.registrationToken).toEqual(expect.any(String));
  });

  it('counts wrong tries of the fixed code as any other, and stops at the fifth', async () => {
    const contacts = newContacts();
    const registrationId = await startDraft();
    await post('/auth/register/otp/send')
      .send({ registrationId, channel: 'sms', address: contacts.mobile })
      .expect(204);
    for (let i = 0; i < 4; i++)
      await post('/auth/register/otp/verify')
        .send({ registrationId, channel: 'sms', code: '000000' })
        .expect(422);
    const fifth = await post('/auth/register/otp/verify')
      .send({ registrationId, channel: 'sms', code: '000000' })
      .expect(429);
    expect(fifth.body.error.code).toBe('otp.attempts_exceeded');
    // the right code no longer opens a code that ran out of tries
    await post('/auth/register/otp/verify')
      .send({ registrationId, channel: 'sms', code: DUMMY_CODE })
      .expect(429);
  });
});

describe('a password reset during the pilot', () => {
  it('sends a volunteer’s code to their email, not their mobile, and the fixed code is refused', async () => {
    const volunteer = await account(h.db, { kind: 'volunteer' });
    const address = `pilot.${volunteer.id.slice(0, 8)}@example.org`;
    await h.db.query(`UPDATE users SET email = $2 WHERE id = $1`, [volunteer.id, address]);
    await post('/auth/password/reset/start').send({ loginId: volunteer.mobile }).expect(204);
    const codes = await h.db.query(`SELECT channel FROM otp_codes WHERE created_by = $1`, [
      volunteer.id,
    ]);
    expect(codes.rows.map((r) => r.channel)).toEqual(['email']);
    const refused = await post('/auth/password/reset/complete')
      .send({ loginId: volunteer.mobile, code: DUMMY_CODE, newPassword: NEW_PASSWORD })
      .expect(422);
    expect(refused.body.error.code).toBe('otp.invalid');
    await post('/auth/password/reset/complete')
      .send({ loginId: volunteer.mobile, code: codeSentTo(address), newPassword: NEW_PASSWORD })
      .expect(204);
    await login(h, volunteer, { password: NEW_PASSWORD });
  });

  it('issues no code to a volunteer without an email, and answers as for anyone', async () => {
    const volunteer = await account(h.db, { kind: 'volunteer' });
    await post('/auth/password/reset/start').send({ loginId: volunteer.mobile }).expect(204);
    const codes = await h.db.query(`SELECT 1 FROM otp_codes WHERE created_by = $1`, [volunteer.id]);
    expect(codes.rowCount).toBe(0);
  });
});

describe('the home during the pilot', () => {
  it('tells the Monitoring Team the end time of the fixed code', async () => {
    const res = await request(h.server())
      .get('/api/v1/me/attention')
      .set(bearer(await login(h, accounts.get(world.users.monitoring)!)))
      .expect(200);
    expect(res.body.meta.dummyOtp).toEqual({
      until: new Date('2099-01-31T23:59:00+06:00').toISOString(),
    });
  });
});

describe('a new mobile during the pilot', () => {
  it('is refused a code by SMS, and no code is stored', async () => {
    const a = await account(h.db, { kind: 'volunteer', role: 'volunteer_general' });
    await f.volunteer(h.db, world.dhaka, a.id, { approved_at: new Date() });
    const session = await login(h, a);
    const asked = await request(h.server())
      .post('/api/v1/me/change-requests')
      .set(bearer(session))
      .send({ field: 'mobile', newValue: f.fakeMobile() })
      .expect(201);
    const refused = await post(`/me/change-requests/${asked.body.data.id}/otp`)
      .set(bearer(session))
      .expect(503);
    expect(refused.body.error.code).toBe('otp.sms_unavailable');
    const codes = await h.db.query(`SELECT 1 FROM otp_codes WHERE created_by = $1`, [a.id]);
    expect(codes.rowCount).toBe(0);
  });
});

describe('the end of the pilot', () => {
  let near: AuthHarness;
  const end = new Date(Date.now() + 3 * 60_000);

  beforeAll(async () => {
    near = await authHarness({ env: { OTP_PILOT_UNTIL: end.toISOString() } });
  });
  afterAll(async () => near.close());

  it('ends a fixed code at the end time, and then every code is real and every screen says so', async () => {
    const send = async () => {
      const contacts = newContacts();
      const started = await request(near.server())
        .post('/api/v1/auth/register/start')
        .send({ kind: 'volunteer' })
        .expect(201);
      const registrationId = started.body.data.registrationId as string;
      await request(near.server())
        .post('/api/v1/auth/register/otp/send')
        .send({ registrationId, channel: 'sms', address: contacts.mobile })
        .expect(204);
      return registrationId;
    };
    const before = await send();
    const row = await near.db.query(
      `SELECT o.expires_at FROM otp_codes o ORDER BY o.created_at DESC LIMIT 1`,
    );
    expect(new Date(row.rows[0].expires_at).getTime()).toBe(end.getTime());
    expect((await near.container.channels.view()).otpDummy).toBe(true);

    near.clock.advance(4 * 60_000);
    // the code issued before the end no longer opens anything
    const expired = await request(near.server())
      .post('/api/v1/auth/register/otp/verify')
      .send({ registrationId: before, channel: 'sms', code: DUMMY_CODE })
      .expect(422);
    expect(expired.body.error.code).toBe('otp.expired');
    // a new registration's code is real now
    const after = await send();
    await request(near.server())
      .post('/api/v1/auth/register/otp/verify')
      .send({ registrationId: after, channel: 'sms', code: DUMMY_CODE })
      .expect(422);
    expect((await near.container.channels.view()).otpDummy).toBe(false);
    expect((await near.container.systemHealth.view()).otpDummy).toBe(false);
  });
});
