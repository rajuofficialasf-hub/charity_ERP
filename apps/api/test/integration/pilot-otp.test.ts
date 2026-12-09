import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EmailAdapter, EmailMessage } from '../../src/notifications/adapters.js';
import { account, type AuthHarness, authHarness, login } from './support/auth-app.js';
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
let h: AuthHarness;

beforeAll(async () => {
  h = await authHarness({
    env: { OTP_PILOT_UNTIL: '2099-01-31T23:59:00+06:00' },
    overrides: { email },
  });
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
      .send({ loginId: volunteer.mobile, code: DUMMY_CODE, newPassword: 'Shapla phul 77' })
      .expect(422);
    expect(refused.body.error.code).toBe('otp.invalid');
    await post('/auth/password/reset/complete')
      .send({ loginId: volunteer.mobile, code: codeSentTo(address), newPassword: 'Shapla phul 77' })
      .expect(204);
    await login(h, volunteer, { password: 'Shapla phul 77' });
  });

  it('issues no code to a volunteer without an email, and answers as for anyone', async () => {
    const volunteer = await account(h.db, { kind: 'volunteer' });
    await post('/auth/password/reset/start').send({ loginId: volunteer.mobile }).expect(204);
    const codes = await h.db.query(`SELECT 1 FROM otp_codes WHERE created_by = $1`, [volunteer.id]);
    expect(codes.rowCount).toBe(0);
  });
});
