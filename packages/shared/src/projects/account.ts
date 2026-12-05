import { signedPaisa } from './budget.js';

/**
 * The buckets of a project's budget ledger (docs/database/DATABASE_SCHEMA.md, "budget_ledger"), in
 * the order the account shows them. The database's bucket CHECK holds the same list.
 */
export const LEDGER_BUCKETS = [
  'allocated',
  'approved',
  'spent',
  'beneficiary_support',
  'advance',
  'actual_expense',
  'voucher_submitted',
  'voucher_verified',
  'returned',
  'expense_claimed',
  'expense_paid',
] as const;

export type LedgerBucket = (typeof LEDGER_BUCKETS)[number];

const BUCKETS: ReadonlySet<string> = new Set(LEDGER_BUCKETS);

export const isLedgerBucket = (value: string): value is LedgerBucket => BUCKETS.has(value);

/**
 * What a ledger row refers to, as the database's reference CHECK holds it; a reversal refers to
 * what the row it cancels refers to.
 */
export const LEDGER_REFERENCES = [
  'project',
  'application',
  'activity',
  'expense_claim',
  'payment',
  'voucher',
  'opening',
] as const;
export type LedgerReference = (typeof LEDGER_REFERENCES)[number];

/** One ledger row as the account reads it: its bucket and its signed decimal amount. */
export interface LedgerAmount {
  bucket: string;
  amount: string;
}

/**
 * A project's account in paisa: the net of each bucket, what is left of the allocation after the
 * money spent, and what is left after the approvals. These two are read from the rows each time,
 * never stored.
 */
export type Account = Record<LedgerBucket, bigint> & {
  remaining: bigint;
  remainingAfterApproved: bigint;
};

/**
 * The account of a list of ledger rows. A reversal is a row of the negated amount, so it nets its
 * row away; a difference row adds or takes its amount. The volunteers' expenses are buckets of
 * their own, never mixed into the money spent on the beneficiaries. The database view
 * `project_budget_summary` sums the same rows the same way.
 */
export function accountOf(rows: readonly LedgerAmount[]): Account {
  const sums = Object.fromEntries(LEDGER_BUCKETS.map((bucket) => [bucket, 0n])) as Record<
    LedgerBucket,
    bigint
  >;
  for (const row of rows) {
    if (!isLedgerBucket(row.bucket)) throw new RangeError(`not a ledger bucket: ${row.bucket}`);
    sums[row.bucket] += signedPaisa(row.amount);
  }
  return {
    ...sums,
    remaining: sums.allocated - sums.spent,
    remainingAfterApproved: sums.allocated - sums.approved,
  };
}
