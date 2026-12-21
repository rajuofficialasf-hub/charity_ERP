import { describe, expect, it } from 'vitest';
import {
  claimDecisionSchema,
  claimEditable,
  claimItemSchema,
  decidedState,
  newClaimItemSchema,
  verifiedTotal,
} from './index.js';

const ITEM_A = '01900000-0000-7000-8000-0000000000a1';
const ITEM_B = '01900000-0000-7000-8000-0000000000b1';
const claimed = [
  { id: ITEM_A, amount: '500.00' },
  { id: ITEM_B, amount: '300.00' },
];

describe('the states of a claim', () => {
  it('lets the claimant change a draft or a claim sent back, never a sent one', () => {
    expect(claimEditable('draft')).toBe(true);
    expect(claimEditable('returned')).toBe(true);
    for (const state of ['submitted', 'verified', 'paid', 'rejected'] as const)
      expect(claimEditable(state)).toBe(false);
  });

  it('decides only a sent claim', () => {
    expect(decidedState('submitted', 'verify')).toBe('verified');
    expect(decidedState('submitted', 'return')).toBe('returned');
    expect(decidedState('submitted', 'reject')).toBe('rejected');
    for (const state of ['draft', 'returned', 'verified', 'paid', 'rejected'] as const)
      expect(decidedState(state, 'verify')).toBeNull();
  });

  it('rejects a claim sent back only while its project is closing, and never verifies it', () => {
    expect(decidedState('returned', 'reject')).toBeNull();
    expect(decidedState('returned', 'reject', true)).toBe('rejected');
    expect(decidedState('returned', 'verify', true)).toBeNull();
    expect(decidedState('returned', 'return', true)).toBeNull();
    expect(decidedState('draft', 'reject', true)).toBeNull();
  });
});

describe('an item of a claim', () => {
  it('has a voucher or a description, and an amount above zero', () => {
    const base = { categoryCode: 'food', amount: '120.50' };
    expect(claimItemSchema.safeParse(base).success).toBe(false);
    expect(claimItemSchema.safeParse({ ...base, description: 'দোকানে রসিদ দেয়নি' }).success).toBe(
      true,
    );
    expect(claimItemSchema.safeParse({ ...base, voucherFileId: ITEM_A }).success).toBe(true);
    expect(
      claimItemSchema.safeParse({ ...base, amount: '0.00', voucherFileId: ITEM_A }).success,
    ).toBe(false);
    // an amount that is not one is refused, never thrown on
    expect(claimItemSchema.safeParse({ ...base, amount: '', voucherFileId: ITEM_A }).success).toBe(
      false,
    );
  });

  it('of a new claim is described, since its voucher comes once the claim exists', () => {
    const base = { categoryCode: 'food', amount: '120.50', description: 'চা' };
    expect(newClaimItemSchema.safeParse(base).success).toBe(true);
    expect(newClaimItemSchema.safeParse({ ...base, voucherFileId: ITEM_A }).success).toBe(false);
    expect(newClaimItemSchema.safeParse({ categoryCode: 'food', amount: '1.00' }).success).toBe(
      false,
    );
  });
});

describe('the verified total', () => {
  it('sums the allowed amounts, a lowered one with its reason', () => {
    const { total, problems } = verifiedTotal(claimed, [
      { itemId: ITEM_A, verifiedAmount: '500.00' },
      { itemId: ITEM_B, verifiedAmount: '250.00', reason: 'রসিদে 250 টাকা' },
    ]);
    expect(problems).toEqual([]);
    expect(total).toBe(75000n);
  });

  it('asks a reason for a lowered amount and never allows more than was claimed', () => {
    expect(
      verifiedTotal(claimed, [
        { itemId: ITEM_A, verifiedAmount: '400.00' },
        { itemId: ITEM_B, verifiedAmount: '300.01' },
      ]).problems,
    ).toEqual([
      { itemId: ITEM_A, code: 'validation.lowered_needs_reason' },
      { itemId: ITEM_B, code: 'validation.not_above_claimed' },
    ]);
  });

  it('wants one amount for every item and none for another', () => {
    const other = '01900000-0000-7000-8000-0000000000c1';
    expect(
      verifiedTotal(claimed, [
        { itemId: ITEM_A, verifiedAmount: '500.00' },
        { itemId: ITEM_A, verifiedAmount: '500.00' },
        { itemId: other, verifiedAmount: '1.00' },
      ]).problems,
    ).toEqual([
      { itemId: ITEM_A, code: 'validation.item_unknown' },
      { itemId: other, code: 'validation.item_unknown' },
      { itemId: ITEM_B, code: 'validation.item_missing' },
    ]);
  });

  it('reads a decision with its reason, and a verification with its amounts', () => {
    expect(
      claimDecisionSchema.safeParse({ decision: 'return', reason: 'রসিদ অস্পষ্ট' }).success,
    ).toBe(true);
    expect(claimDecisionSchema.safeParse({ decision: 'reject' }).success).toBe(false);
    expect(claimDecisionSchema.safeParse({ decision: 'verify', items: [] }).success).toBe(false);
  });
});
