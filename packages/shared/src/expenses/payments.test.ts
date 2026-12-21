import { describe, expect, it } from 'vitest';
import {
  advanceReturned,
  claimPaymentSchema,
  normaliseTransactionId,
  projectPaymentSchema,
} from './index.js';

const base = { paidOn: '2026-12-05', amount: '450.00', methodCode: 'bkash' };

describe('a payment record', () => {
  it('asks a transaction id of every method but cash', () => {
    expect(claimPaymentSchema.safeParse(base).success).toBe(false);
    expect(claimPaymentSchema.safeParse({ ...base, transactionId: 'TX123' }).success).toBe(true);
    expect(claimPaymentSchema.safeParse({ ...base, methodCode: 'cash' }).success).toBe(true);
  });

  it('takes a real date and an amount above zero', () => {
    const paid = { ...base, transactionId: 'TX1' };
    expect(claimPaymentSchema.safeParse({ ...paid, paidOn: '2026-02-30' }).success).toBe(false);
    expect(claimPaymentSchema.safeParse({ ...paid, amount: '0.00' }).success).toBe(false);
  });

  it('refuses an amount that is not one, and never throws on it', () => {
    const paid = { ...base, transactionId: 'TX1' };
    for (const amount of ['', 'abc', '12.345', '-5'])
      expect(claimPaymentSchema.safeParse({ ...paid, amount }).success).toBe(false);
  });

  it('pays a beneficiary or an advance on one application', () => {
    const paid = {
      ...base,
      transactionId: 'TX1',
      applicationId: '01900000-0000-7000-8000-0000000000a1',
    };
    expect(projectPaymentSchema.safeParse({ ...paid, type: 'advance' }).success).toBe(true);
    expect(
      projectPaymentSchema.safeParse({ ...paid, type: 'volunteer_reimbursement' }).success,
    ).toBe(false);
  });
});

describe('a transaction id', () => {
  it('is compared without spaces and in capitals', () => {
    expect(normaliseTransactionId(' tx 123 ')).toBe('TX123');
    expect(normaliseTransactionId('TX123')).toBe(normaliseTransactionId('tx123 '));
  });
});

describe('an advance reconciled', () => {
  it('returns the advance less its actual expense', () => {
    expect(advanceReturned('10000.00', '8500.00')).toBe(150000n);
    expect(advanceReturned('10000.00', '10000.00')).toBe(0n);
  });
});
