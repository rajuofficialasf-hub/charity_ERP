import { describe, expect, it } from 'vitest';
import { LEDGER_BUCKETS, accountOf, budgetExceededBy, usedAbove, usedPercent } from './account.js';
import { fromPaisa, signedPaisa } from './budget.js';

const row = (bucket: string, amount: string) => ({ bucket, amount });

describe('the account of a project', () => {
  it('sums every bucket, and is all zero without rows', () => {
    const empty = accountOf([]);
    for (const bucket of LEDGER_BUCKETS) expect(empty[bucket]).toBe(0n);
    expect(empty.remaining).toBe(0n);

    const account = accountOf(LEDGER_BUCKETS.map((bucket, i) => row(bucket, `${i + 1}.25`)));
    LEDGER_BUCKETS.forEach((bucket, i) => expect(account[bucket]).toBe(BigInt(i + 1) * 100n + 25n));
  });

  it('nets a reversal to zero and a difference row into its bucket', () => {
    const account = accountOf([
      row('approved', '1500.00'),
      row('approved', '-1500.00'),
      row('allocated', '300000.00'),
      row('allocated', '-15000.50'),
    ]);
    expect(account.approved).toBe(0n);
    expect(account.allocated).toBe(28499950n);
  });

  it('keeps remaining as allocated less spent, and the room left after the approvals', () => {
    const account = accountOf([
      row('allocated', '100000.00'),
      row('approved', '45000.00'),
      row('spent', '30000.00'),
      row('expense_paid', '2500.00'),
    ]);
    expect(fromPaisa(account.remaining)).toBe('70000.00');
    expect(fromPaisa(account.remainingAfterApproved)).toBe('55000.00');
  });

  it('shows an overspent budget as a negative remaining', () => {
    const account = accountOf([row('allocated', '1000.00'), row('spent', '1000.01')]);
    expect(fromPaisa(account.remaining)).toBe('-0.01');
  });

  it('loses no paisa over many small rows', () => {
    const rows = Array.from({ length: 1000 }, () => row('spent', '0.01'));
    expect(accountOf(rows).spent).toBe(1000n);
  });

  it('refuses a row of a bucket it does not know', () => {
    expect(() => accountOf([row('donations', '10.00')])).toThrow(RangeError);
  });
});

describe('signed amounts', () => {
  it('reads and writes a negative amount exactly', () => {
    expect(signedPaisa('-1500.5')).toBe(-150050n);
    expect(signedPaisa('12.30')).toBe(1230n);
    expect(fromPaisa(-150050n)).toBe('-1500.50');
    expect(fromPaisa(-5n)).toBe('-0.05');
    expect(() => signedPaisa('--1')).toThrow(RangeError);
  });
});

describe('the used share of a planned budget', () => {
  it('is the whole percent of the plan the money spent has used, rounded down', () => {
    expect(usedPercent(100000n, 0n)).toBe(0);
    expect(usedPercent(100000n, 90000n)).toBe(90);
    expect(usedPercent(100000n, 91550n)).toBe(91);
    expect(usedPercent(100000n, 100001n)).toBe(100);
    expect(usedPercent(100000n, 250000n)).toBe(250);
  });

  it('is unknown without a plan', () => {
    expect(usedPercent(null, 500n)).toBeNull();
    expect(usedPercent(0n, 500n)).toBeNull();
  });

  it('is above a percentage only past it, by the amounts and not the rounded share', () => {
    expect(usedAbove(100000n, 90000n, 90)).toBe(false);
    expect(usedAbove(100000n, 90001n, 90)).toBe(true);
    expect(usedAbove(100000n, 100000n, 100)).toBe(false);
    expect(usedAbove(null, 90001n, 90)).toBe(false);
    expect(usedAbove(0n, 1n, 90)).toBe(false);
  });
});

describe('the budget passed', () => {
  it('is nothing within the budget', () => {
    const account = accountOf([row('allocated', '150000.00'), row('approved', '150000.00')]);
    expect(budgetExceededBy(account)).toBe(0n);
  });

  it('is what the approvals passed the allocation by', () => {
    // a target of 100 at 1500 each, and 116 approved
    const account = accountOf([row('allocated', '150000.00'), row('approved', '174000.00')]);
    expect(fromPaisa(budgetExceededBy(account))).toBe('24000.00');
  });

  it('is what the money spent passed it by, when that is more than the approvals', () => {
    const account = accountOf([
      row('allocated', '1000.00'),
      row('approved', '900.00'),
      row('spent', '1200.50'),
    ]);
    expect(fromPaisa(budgetExceededBy(account))).toBe('200.50');
  });

  it('is nothing without an allocation to pass', () => {
    expect(budgetExceededBy(accountOf([row('approved', '5000.00')]))).toBe(0n);
  });
});
