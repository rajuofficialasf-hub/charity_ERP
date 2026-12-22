/**
 * Money as whole paisa in BigInt, so sums and products are exact at any size (the planned budget
 * and the fund-source total are compared to the paisa). Amounts arrive as decimal strings with up
 * to two decimals, as the API and the numeric(14,2) columns give them.
 */
// eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions without nesting: linear
const AMOUNT = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

/** Whether a string is an amount this module reads (not negative, at most two decimals). */
export function isAmount(amount: string): boolean {
  return AMOUNT.test(amount.trim());
}

export function toPaisa(amount: string): bigint {
  const match = AMOUNT.exec(amount.trim());
  if (!match) throw new RangeError(`not an amount: ${amount}`);
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

/**
 * An amount that may be negative, as a ledger row's difference or reversal carries it: a minus sign
 * before an amount this module reads.
 */
export function signedPaisa(amount: string): bigint {
  const trimmed = amount.trim();
  return trimmed.startsWith('-') ? -toPaisa(trimmed.slice(1)) : toPaisa(trimmed);
}

export function fromPaisa(paisa: bigint): string {
  const sign = paisa < 0n ? '-' : '';
  const whole = paisa < 0n ? -paisa : paisa;
  return `${sign}${whole / 100n}.${String(whole % 100n).padStart(2, '0')}`;
}

export function sumPaisa(amounts: readonly string[]): bigint {
  return amounts.reduce((total, amount) => total + toPaisa(amount), 0n);
}

/** Cost per beneficiary × target beneficiaries, or null while either is missing. */
export function plannedBudgetPaisa(
  costPerBeneficiary: string | null,
  targetBeneficiaries: number | null,
): bigint | null {
  if (costPerBeneficiary === null || targetBeneficiaries === null) return null;
  return toPaisa(costPerBeneficiary) * BigInt(targetBeneficiaries);
}

/**
 * The workflows whose budget counts units given rather than applications: tree planting plans,
 * approves and spends by saplings, so its cost and target are per sapling.
 */
export const PER_UNIT_WORKFLOWS: readonly string[] = ['open_application_visit'];

/** Whether a session of this workflow budgets per unit (a sapling) instead of per application. */
export function budgetsPerUnit(workflowKey: string | null | undefined): boolean {
  return typeof workflowKey === 'string' && PER_UNIT_WORKFLOWS.includes(workflowKey);
}

/**
 * What one application costs the budget at the project's cost per beneficiary: that cost, or on
 * work counted in units the cost of each unit times the units fixed at the approval, and nothing
 * before a number is fixed. Nothing while the cost is unset or not above zero.
 */
export function applicationCostPaisa(
  cost: string | null,
  perUnit: boolean,
  units: number | null,
): bigint {
  if (cost === null) return 0n;
  const each = signedPaisa(cost);
  if (each <= 0n) return 0n;
  if (!perUnit) return each;
  return units !== null && units > 0 ? each * BigInt(units) : 0n;
}

/** numeric(14,2): a planned budget is below 10^14 paisa, or the column cannot hold it. */
export const BUDGET_LIMIT_PAISA = 10n ** 14n;
