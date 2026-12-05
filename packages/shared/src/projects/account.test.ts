import { describe, expect, it } from 'vitest';
import { LEDGER_BUCKETS, accountOf, returnedPaisa } from './account.js';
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

describe('the amount returned from an advance', () => {
  it('is the advance less the actual expense', () => {
    expect(fromPaisa(returnedPaisa(signedPaisa('10000.00'), signedPaisa('8500.00')))).toBe(
      '1500.00',
    );
    expect(returnedPaisa(signedPaisa('500.00'), signedPaisa('500.00'))).toBe(0n);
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
