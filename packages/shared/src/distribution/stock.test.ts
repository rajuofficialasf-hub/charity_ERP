import { describe, expect, it } from 'vitest';
import { EMPTY_STOCK_ACCOUNT, stockBalance, sumStockAccounts, transitLoss } from './stock.js';

describe('the balance of a stock account', () => {
  it('balances when nothing is sent', () => {
    expect(stockBalance(EMPTY_STOCK_ACCOUNT)).toEqual({ difference: 0, balanced: true });
  });

  it('balances when sent equals distributed, remaining and damaged together', () => {
    expect(stockBalance({ sent: 50, distributed: 44, remaining: 4, damaged: 2 })).toEqual({
      difference: 0,
      balanced: true,
    });
  });

  it('shows a positive difference when more was sent than is accounted for', () => {
    expect(stockBalance({ sent: 50, distributed: 40, remaining: 4, damaged: 2 })).toEqual({
      difference: 4,
      balanced: false,
    });
  });

  it('shows a negative difference when more is accounted for than was sent', () => {
    expect(stockBalance({ sent: 50, distributed: 48, remaining: 4, damaged: 2 })).toEqual({
      difference: -4,
      balanced: false,
    });
  });
});

describe('a shortfall at receipt', () => {
  it('counts the packages missing on arrival as lost in transit', () => {
    expect(transitLoss(50, 48)).toBe(2);
  });

  it('counts nothing when every package arrived', () => {
    expect(transitLoss(50, 50)).toBe(0);
  });

  it('never counts a negative loss', () => {
    expect(transitLoss(50, 52)).toBe(0);
  });
});

describe('the project total', () => {
  it('adds every cell of the volunteers’ accounts', () => {
    const a = { sent: 50, received: 48, distributed: 40, remaining: 6, damaged: 2, shortage: 1 };
    const b = { sent: 20, received: 20, distributed: 19, remaining: 1, damaged: 0, shortage: 0 };
    expect(sumStockAccounts([a, b])).toEqual({
      sent: 70,
      received: 68,
      distributed: 59,
      remaining: 7,
      damaged: 2,
      shortage: 1,
    });
  });

  it('is empty for no volunteers', () => {
    expect(sumStockAccounts([])).toEqual(EMPTY_STOCK_ACCOUNT);
  });
});
