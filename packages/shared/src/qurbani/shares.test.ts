import { describe, expect, it } from 'vitest';
import { donorCounts, type SessionPrices, sessionPricesOf } from './shares.js';

const prices: SessionPrices = { cowShare: '14000.00', goat: '16000.00' };
const row = { amount: null, purpose: null, cowShares: null, goats: null };

describe('the counts of a donor', () => {
  it('takes the counts written in the sheet over the amount', () => {
    expect(donorCounts({ ...row, amount: '50000', cowShares: 2, goats: 1 }, prices)).toEqual({
      cowShares: 2,
      goats: 1,
      proposed: false,
      mismatch: true,
      needsCount: false,
    });
  });

  it('proposes one share from 14000 at the share price', () => {
    expect(donorCounts({ ...row, amount: '14000', purpose: 'cow_share' }, prices)).toMatchObject({
      cowShares: 1,
      goats: 0,
      proposed: true,
    });
  });

  it('proposes one goat from 16000 at the goat price', () => {
    expect(donorCounts({ ...row, amount: '16000.00', purpose: 'goat' }, prices)).toMatchObject({
      cowShares: 0,
      goats: 1,
      proposed: true,
    });
  });

  it('proposes seven shares for a whole cow', () => {
    expect(donorCounts({ ...row, amount: '98000', purpose: 'whole_cow' }, prices)).toEqual({
      cowShares: 7,
      goats: 0,
      proposed: true,
      mismatch: false,
      needsCount: false,
    });
  });

  it('warns when 97999 is paid for seven shares', () => {
    expect(donorCounts({ ...row, amount: '97999', cowShares: 7 }, prices).mismatch).toBe(true);
    expect(donorCounts({ ...row, amount: '97999', purpose: 'whole_cow' }, prices).mismatch).toBe(
      true,
    );
  });

  it('reads an SSL row without a purpose only when exactly one price fits', () => {
    expect(donorCounts({ ...row, amount: '28000' }, prices)).toMatchObject({
      cowShares: 2,
      goats: 0,
    });
    expect(donorCounts({ ...row, amount: '32000' }, prices)).toMatchObject({
      cowShares: 0,
      goats: 2,
    });
    expect(donorCounts({ ...row, amount: '112000' }, prices).needsCount).toBe(true);
  });

  it('needs a count when the amount fits neither price', () => {
    expect(donorCounts({ ...row, amount: '15000', purpose: 'cow_share' }, prices).needsCount).toBe(
      true,
    );
    expect(donorCounts({ ...row, amount: '15000' }, prices).needsCount).toBe(true);
  });

  it('proposes nothing while the session has no prices, and warns of nothing', () => {
    const none = { cowShare: null, goat: null };
    expect(donorCounts({ ...row, amount: '14000', purpose: 'cow_share' }, none).needsCount).toBe(
      true,
    );
    expect(donorCounts({ ...row, amount: '1', cowShares: 3 }, none).mismatch).toBe(false);
  });
});

describe("the session's prices", () => {
  it('reads both prices from the component settings', () => {
    expect(sessionPricesOf({ cow_share_price: '14000.00', goat_price: '16000.00' })).toEqual(
      prices,
    );
  });

  it("reads none when the PM set none, or the settings are not the component's", () => {
    expect(sessionPricesOf({})).toEqual({ cowShare: null, goat: null });
    expect(sessionPricesOf(null)).toEqual({ cowShare: null, goat: null });
    expect(sessionPricesOf({ cow_share_price: 'many' })).toEqual({ cowShare: null, goat: null });
  });
});
