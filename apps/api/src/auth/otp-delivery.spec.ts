import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailAdapter, SmsAdapter } from '../notifications/adapters.js';
import type { DirectDelivery, DirectDeliveries } from '../notifications/direct-deliveries.js';
import { OtpDeliveryService, otpStartupMessage } from './otp.service.js';

const env = { OTP_DUMMY_ENABLED: false } as Env;
const logger = { info: vi.fn() } as unknown as Logger;

/** The deliveries page's record, kept in memory. */
function recorder() {
  const records: DirectDelivery[] = [];
  const deliveries = {
    record: vi.fn(async (d: DirectDelivery) => {
      records.push(d);
    }),
  } as unknown as DirectDeliveries;
  return { records, deliveries };
}

class ProviderRefused extends Error {
  override name = 'ProviderRefused';
}

// The pilot runs the fixed code until a named end time, and only for a new registration's mobile.
describe('the pilot’s dummy code', () => {
  const until = new Date('2027-01-31T18:00:00Z');
  const pilotEnv = {
    OTP_DUMMY_ENABLED: true,
    OTP_DUMMY_CODE: '583104',
    OTP_PILOT_UNTIL: until,
  } as Env;
  const registrationSms = {
    purpose: 'registration',
    channel: 'sms',
    address: '01700000001',
  } as const;

  function pilot(now: Date) {
    const sms = { send: vi.fn(async () => ({ providerMessageId: 's' })) } as SmsAdapter;
    const email = { send: vi.fn(async () => ({ providerMessageId: 'e' })) } as EmailAdapter;
    const clock = { now: () => now };
    const delivery = new OtpDeliveryService(pilotEnv, sms, email, logger, undefined, clock);
    return { sms, email, delivery };
  }

  it('gives the fixed code to a registration’s mobile before the end, and sends nothing', async () => {
    const { sms, delivery } = pilot(new Date('2027-01-31T17:59:00Z'));
    expect(delivery.dummy).toBe(true);
    expect(delivery.newCode(registrationSms)).toBe('583104');
    await delivery.deliver(registrationSms, '583104', 'bn', 'otp_registration_sms');
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('sends a random code by email, registration or reset, through SMTP', async () => {
    const { email, delivery } = pilot(new Date('2027-01-10T08:00:00Z'));
    for (const purpose of ['registration', 'password_reset', 'contact_change'] as const) {
      const target = { purpose, channel: 'email', address: 'someone@example.org' } as const;
      const code = delivery.newCode(target);
      expect(code, purpose).not.toBe('583104');
      expect(code, purpose).toMatch(/^\d{6}$/);
      await delivery.deliver(target, code, 'bn', 'otp_password_reset');
    }
    expect(email.send).toHaveBeenCalledTimes(3);
  });

  it('refuses every other code by SMS while no gateway exists', () => {
    const { delivery } = pilot(new Date('2027-01-10T08:00:00Z'));
    for (const purpose of ['password_reset', 'contact_change'] as const)
      expect(
        () => delivery.assertSendable({ purpose, channel: 'sms', address: '01700000001' }),
        purpose,
      ).toThrow(expect.objectContaining({ code: 'otp.sms_unavailable', status: 503 }));
    expect(() => delivery.assertSendable(registrationSms)).not.toThrow();
  });

  it('issues real codes once the end has passed, without a restart', async () => {
    const { sms, delivery } = pilot(until);
    expect(delivery.dummy).toBe(false);
    const code = delivery.newCode(registrationSms);
    expect(code).not.toBe('583104');
    await delivery.deliver(registrationSms, code, 'bn', 'otp_registration_sms');
    expect(sms.send).toHaveBeenCalledOnce();
  });

  it('names the end time in the start-up warning', () => {
    const message = otpStartupMessage(true, until);
    expect(message.level).toBe('warn');
    expect(message.text).toContain('2027-01-31T18:00:00.000Z');
    expect(message.text).toContain('registration');
  });
});

// Each real one-time code is listed on the deliveries page as sent or failed, never with the code.
describe('the record of a one-time code', () => {
  it('lists a code the provider took as sent, without the code', async () => {
    const { records, deliveries } = recorder();
    const sms = { send: vi.fn(async () => ({})) } as unknown as SmsAdapter;
    const email = { send: vi.fn() } as unknown as EmailAdapter;
    await new OtpDeliveryService(env, sms, email, logger, deliveries).deliver(
      { purpose: 'password_reset', channel: 'sms', address: '01700000001' },
      '482913',
      'bn',
      'otp_password_reset',
    );
    expect(sms.send).toHaveBeenCalledOnce();
    expect(records).toEqual([
      {
        templateKey: 'otp_password_reset',
        channel: 'sms',
        address: '01700000001',
        status: 'sent',
      },
    ]);
    expect(JSON.stringify(records)).not.toContain('482913');
  });

  it('lists a code the provider refused as failed with the error class, and still fails the send', async () => {
    const { records, deliveries } = recorder();
    const sms = { send: vi.fn() } as unknown as SmsAdapter;
    const email = {
      send: vi.fn(async () => {
        throw new ProviderRefused('550 mailbox unavailable');
      }),
    } as unknown as EmailAdapter;
    await expect(
      new OtpDeliveryService(env, sms, email, logger, deliveries).deliver(
        { purpose: 'registration', channel: 'email', address: 'someone@example.org' },
        '482913',
        'en',
        'otp_registration_email',
      ),
    ).rejects.toThrow(ProviderRefused);
    expect(records).toEqual([
      {
        templateKey: 'otp_registration_email',
        channel: 'email',
        address: 'someone@example.org',
        status: 'failed',
        error: 'ProviderRefused',
      },
    ]);
  });
});
