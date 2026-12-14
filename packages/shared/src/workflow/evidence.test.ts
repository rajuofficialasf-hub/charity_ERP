import { describe, expect, it } from 'vitest';
import { evidenceDifference, placardRecordSchema } from './evidence.js';

describe('the difference between the vouchers and the support paid', () => {
  it('names what was spent less, still booking the whole payment', () => {
    expect(evidenceDifference('18000.50', '25000.00')).toEqual({
      kind: 'less',
      amount: '6999.50',
      actualExpense: '25000.00',
    });
  });

  it('is nothing when the vouchers match the payment', () => {
    expect(evidenceDifference('25000', '25000.00')).toEqual({
      kind: 'equal',
      amount: '0.00',
      actualExpense: '25000.00',
    });
  });

  it('names what the beneficiary added, booking no more than the payment', () => {
    expect(evidenceDifference('27500', '25000')).toEqual({
      kind: 'more',
      amount: '2500.00',
      actualExpense: '25000.00',
    });
  });
});

describe('the placard of the purchase', () => {
  it('takes a client id and an optional note, an empty note kept as none', () => {
    const id = '01900000-0000-7000-8000-000000000001';
    expect(placardRecordSchema.parse({ clientUuid: id, comment: '  ' })).toEqual({
      clientUuid: id,
    });
    expect(placardRecordSchema.parse({ clientUuid: id, comment: 'সেলাই মেশিন' })).toEqual({
      clientUuid: id,
      comment: 'সেলাই মেশিন',
    });
    expect(placardRecordSchema.safeParse({ comment: 'x' }).success).toBe(false);
  });
});
