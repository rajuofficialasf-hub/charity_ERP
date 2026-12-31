import { describe, expect, it } from 'vitest';
import {
  LEDGER_BUCKETS,
  accountOf as accountOfRows,
  budgetExceededBy,
  fundTotals,
  type LedgerAmount,
  type UsedBucket,
  usedAbove,
  usedBucketOf,
  usedPercent,
} from './account.js';
import { fromPaisa, signedPaisa } from './budget.js';
import { WORKFLOW_KEYS } from './workflow-defaults.js';

const row = (bucket: string, amount: string) => ({ bucket, amount });
// the money a project has used, as each shipped template names it (its `money` field)
const USED_BY: Record<string, unknown> = {
  advance_voucher: { used: 'actual_expense' },
  implementation_evidence: { used: 'actual_expense' },
};
// a distribution project unless a test names its workflow
const accountOf = (rows: Parameters<typeof accountOfRows>[0], workflowKey = 'distribution') =>
  accountOfRows(rows, usedBucketOf(USED_BY[workflowKey]));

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

  it('counts as used the money spent where the work books it so', () => {
    for (const key of ['distribution', 'construction', 'open_application_visit', 'qurbani']) {
      const account = accountOf(
        [row('allocated', '1000.00'), row('spent', '300.00'), row('actual_expense', '200.00')],
        key,
      );
      expect(usedBucketOf(USED_BY[key])).toBe('spent');
      expect(fromPaisa(account.used)).toBe('300.00');
      expect(fromPaisa(account.remaining)).toBe('700.00');
    }
  });

  it('counts as used the actual expense on a tube well and a self-reliance family, never the advance', () => {
    for (const key of ['advance_voucher', 'implementation_evidence']) {
      const advanced = accountOf(
        [
          row('allocated', '90000.00'),
          row('advance', '20000.00'),
          row('beneficiary_support', '5000.00'),
        ],
        key,
      );
      expect(advanced.used).toBe(0n);
      const settled = accountOf(
        [
          row('allocated', '90000.00'),
          row('advance', '20000.00'),
          row('actual_expense', '18000.00'),
        ],
        key,
      );
      expect(usedBucketOf(USED_BY[key])).toBe('actual_expense');
      expect(fromPaisa(settled.used)).toBe('18000.00');
      expect(fromPaisa(settled.remaining)).toBe('72000.00');
    }
  });

  it('never counts an advance, a voucher, money returned or a volunteer expense as used', () => {
    const others = LEDGER_BUCKETS.filter(
      (b) => !['allocated', 'approved', 'spent', 'actual_expense'].includes(b),
    );
    for (const key of WORKFLOW_KEYS) {
      const base = [row('allocated', '1000.00'), row(usedBucketOf(USED_BY[key]), '100.00')];
      const plain = accountOf(base, key);
      const busy = accountOf([...base, ...others.map((b) => row(b, '75.00'))], key);
      expect(busy.used, key).toBe(plain.used);
      expect(busy.remaining, key).toBe(plain.remaining);
      expect(busy.remainingAfterApproved, key).toBe(plain.remainingAfterApproved);
    }
  });

  it('reads the money spent where the template names no other bucket, or an unknown one', () => {
    expect(usedBucketOf(undefined)).toBe('spent');
    expect(usedBucketOf({})).toBe('spent');
    expect(usedBucketOf({ used: 'advance' })).toBe('spent');
    expect(usedBucketOf({ used: 'actual_expense' })).toBe('actual_expense');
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

  it('is what the actual expense of a tube well session passed it by', () => {
    const account = accountOf(
      [row('allocated', '1000.00'), row('advance', '5000.00'), row('actual_expense', '1100.00')],
      'advance_voucher',
    );
    expect(fromPaisa(budgetExceededBy(account))).toBe('100.00');
  });

  it('is nothing without an allocation to pass', () => {
    expect(budgetExceededBy(accountOf([row('approved', '5000.00')]))).toBe(0n);
  });
});

describe('the money by fund source', () => {
  const project = (
    source: string,
    label: string | null,
    planned: bigint | null,
    rows: LedgerAmount[],
    used: UsedBucket = 'spent',
  ) => ({ source, label, planned, account: accountOfRows(rows, used) });

  it('counts the projects of each source and sums their planned, used and remaining money', () => {
    const totals = fundTotals([
      project('zakat', null, 100_000n, [
        { bucket: 'allocated', amount: '1000.00' },
        { bucket: 'spent', amount: '300.00' },
      ]),
      project('general', null, null, [{ bucket: 'allocated', amount: '500.00' }]),
      project('zakat', null, 50_000n, [
        { bucket: 'allocated', amount: '500.00' },
        { bucket: 'spent', amount: '200.00' },
      ]),
    ]);
    expect(totals.map((t) => [t.source, t.projects, t.planned, t.used, t.remaining])).toEqual([
      ['zakat', 2, 150_000n, 50_000n, 100_000n],
      ['general', 1, 0n, 0n, 50_000n],
    ]);
  });

  it('keeps an advance and the volunteers’ expenses out of the money used', () => {
    const [water] = fundTotals([
      project(
        'sadaqah',
        null,
        null,
        [
          { bucket: 'allocated', amount: '2000.00' },
          { bucket: 'advance', amount: '800.00' },
          { bucket: 'actual_expense', amount: '500.00' },
          { bucket: 'expense_claimed', amount: '90.00' },
          { bucket: 'expense_paid', amount: '60.00' },
        ],
        'actual_expense',
      ),
    ]);
    expect(water).toMatchObject({
      used: 50_000n,
      advance: 80_000n,
      remaining: 150_000n,
      expenseClaimed: 9_000n,
      expensePaid: 6_000n,
    });
  });

  it('gives each named donor a row of their own, after the kinds of source', () => {
    const totals = fundTotals([
      project('donor', 'রহিম ফাউন্ডেশন', null, []),
      project('general', null, null, []),
      project('donor', 'করিম ট্রাস্ট', null, []),
      project('donor', 'রহিম ফাউন্ডেশন', null, []),
    ]);
    expect(totals.map((t) => [t.source, t.label, t.projects])).toEqual([
      ['general', null, 1],
      ['donor', 'করিম ট্রাস্ট', 1],
      ['donor', 'রহিম ফাউন্ডেশন', 2],
    ]);
  });
});
