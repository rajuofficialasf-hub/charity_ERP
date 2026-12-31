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

/** The buckets a workflow's template may name as the money its projects have used. */
export const USED_BUCKETS = ['spent', 'actual_expense'] as const;
export type UsedBucket = (typeof USED_BUCKETS)[number];

/**
 * The bucket that holds what a project has used of its budget, as its workflow's template names it
 * in `money.used`: the actual expense where the money for the beneficiaries is booked so (a tube
 * well's verified vouchers, a family's completed purchase), and the money spent where the template
 * says nothing. An advance is never used by itself; only the actual expense it settles is.
 */
export const usedBucketOf = (money: unknown): UsedBucket =>
  typeof money === 'object' &&
  money !== null &&
  (money as { used?: unknown }).used === 'actual_expense'
    ? 'actual_expense'
    : 'spent';

/**
 * A project's account in paisa: the net of each bucket, what the project has used of its budget,
 * what is left of the allocation after it, and what is left after the approvals. These are read
 * from the rows each time, never stored.
 */
export type Account = Record<LedgerBucket, bigint> & {
  used: bigint;
  remaining: bigint;
  remainingAfterApproved: bigint;
};

/**
 * The share of a planned budget the money spent has used, in whole percent rounded down; null
 * while there is no plan to measure it against.
 */
export function usedPercent(planned: bigint | null, used: bigint): number | null {
  if (planned === null || planned <= 0n) return null;
  return Number((used * 100n) / planned);
}

/**
 * Whether the money spent is above a percentage of the planned budget, judged on the amounts
 * themselves and not on the rounded share. Never without a plan.
 */
export function usedAbove(planned: bigint | null, used: bigint, percent: number): boolean {
  return planned !== null && planned > 0n && used * 100n > planned * BigInt(percent);
}

/**
 * How far the project has passed its allocated budget: the larger of its approvals and what it has
 * used, less the allocation; nothing within the budget or without an allocation. A mark only:
 * nothing is refused for it.
 */
export function budgetExceededBy(account: Account): bigint {
  if (account.allocated <= 0n) return 0n;
  const used = account.approved > account.used ? account.approved : account.used;
  return used > account.allocated ? used - account.allocated : 0n;
}

/**
 * The net of each bucket of a project's ledger rows. A reversal is a row of the negated amount, so
 * it nets its row away; a difference row adds or takes its amount.
 */
export function ledgerSums(rows: readonly LedgerAmount[]): Record<LedgerBucket, bigint> {
  const sums = Object.fromEntries(LEDGER_BUCKETS.map((bucket) => [bucket, 0n])) as Record<
    LedgerBucket,
    bigint
  >;
  for (const row of rows) {
    if (!isLedgerBucket(row.bucket)) throw new RangeError(`not a ledger bucket: ${row.bucket}`);
    sums[row.bucket] += signedPaisa(row.amount);
  }
  return sums;
}

/**
 * The account of a project's ledger rows, with what it has used read from the bucket its
 * workflow's template names (`usedBucketOf`). The volunteers' expenses are buckets of their own,
 * never mixed into the money used for the beneficiaries. The database view `project_budget_summary`
 * sums the same rows the same way, from the same template field.
 */
export function accountOf(rows: readonly LedgerAmount[], usedBucket: UsedBucket): Account {
  const sums = ledgerSums(rows);
  const used = sums[usedBucket];
  return {
    ...sums,
    used,
    remaining: sums.allocated - used,
    remainingAfterApproved: sums.allocated - sums.approved,
  };
}

/** One project's fund and money, as the totals by fund source read it. */
export interface FundedProject {
  /** The kind of the project's one fund: zakat, sadaqah, a general donation or a named donor. */
  source: string;
  /** The donor's name of a named donor's fund; the other kinds have none. */
  label: string | null;
  /** The planned budget in paisa; null while it has no plan. */
  planned: bigint | null;
  account: Account;
}

/** The money of every project of one fund, in paisa; the planned sum counts the known plans. */
export interface FundTotal {
  source: string;
  label: string | null;
  projects: number;
  planned: bigint;
  allocated: bigint;
  used: bigint;
  remaining: bigint;
  advance: bigint;
  expenseClaimed: bigint;
  expensePaid: bigint;
}

/** The order the kinds of fund are listed in, a named donor last. */
const FUND_ORDER = ['zakat', 'sadaqah', 'general', 'donor'];

/**
 * The money of projects summed by their fund: one row per kind of fund, and one per named donor.
 * What each project has used comes from its own account, so an advance is never in it, and the
 * volunteers' expenses stay two figures of their own beside it.
 */
export function fundTotals(projects: readonly FundedProject[]): FundTotal[] {
  const totals = new Map<string, FundTotal>();
  for (const p of projects) {
    const label = p.source === 'donor' ? p.label : null;
    const key = `${p.source}\u0000${label ?? ''}`;
    let total = totals.get(key);
    if (!total) {
      total = {
        source: p.source,
        label,
        projects: 0,
        planned: 0n,
        allocated: 0n,
        used: 0n,
        remaining: 0n,
        advance: 0n,
        expenseClaimed: 0n,
        expensePaid: 0n,
      };
      totals.set(key, total);
    }
    total.projects += 1;
    total.planned += p.planned ?? 0n;
    total.allocated += p.account.allocated;
    total.used += p.account.used;
    total.remaining += p.account.remaining;
    total.advance += p.account.advance;
    total.expenseClaimed += p.account.expense_claimed;
    total.expensePaid += p.account.expense_paid;
  }
  const rank = (source: string) => {
    const at = FUND_ORDER.indexOf(source);
    return at === -1 ? FUND_ORDER.length : at;
  };
  return [...totals.values()].sort(
    (a, b) => rank(a.source) - rank(b.source) || (a.label ?? '').localeCompare(b.label ?? ''),
  );
}
