/**
 * The outcomes a volunteer chooses for an application on the distribution day, and what each
 * asks and does. "Not distributed" is not among them: the project's close sets it on every
 * application that never received its package.
 */
export const DISTRIBUTION_OUTCOMES = [
  'distributed',
  'partial',
  'later',
  'absent',
  'shortage',
  'damaged',
  'deceased_relocated',
] as const;
export type DistributionOutcome = (typeof DISTRIBUTION_OUTCOMES)[number];

/** The outcome the close gives an application that never received its package. */
export const NOT_DISTRIBUTED = 'not_distributed';

/** What a reported death or relocation asks the profile to become, once an official confirms. */
export const REPORTED_STATUSES = ['deceased', 'relocated'] as const;
export type ReportedStatus = (typeof REPORTED_STATUSES)[number];

export interface OutcomeRule {
  reason: 'required' | 'optional' | 'none';
  /** The row ticks the items of the package received, and leaves at least one for later. */
  items: boolean;
  /** The row names the day the beneficiary will come. */
  laterDate: boolean;
  /** The row says whether the beneficiary died or left the area. */
  status: boolean;
  /** The package leaves the volunteer's hands to the beneficiary, so it counts as distributed. */
  handsOver: boolean;
  /** The package counts in the damaged cell, with photos of the damage. */
  damages: boolean;
}

const NOTHING: OutcomeRule = {
  reason: 'none',
  items: false,
  laterDate: false,
  status: false,
  handsOver: false,
  damages: false,
};

/** One rule per outcome; the request schema, the API and the screens all read it. */
export const OUTCOME_RULES: Readonly<Record<DistributionOutcome, OutcomeRule>> = {
  distributed: { ...NOTHING, handsOver: true },
  partial: { ...NOTHING, items: true, handsOver: true },
  later: { ...NOTHING, laterDate: true },
  absent: { ...NOTHING, reason: 'required' },
  shortage: { ...NOTHING, reason: 'optional' },
  damaged: { ...NOTHING, reason: 'required', damages: true },
  deceased_relocated: { ...NOTHING, reason: 'required', status: true },
};

/** The outcomes whose rows hand a package over, wholly or in part. */
export const HANDOVER_OUTCOMES: readonly DistributionOutcome[] = DISTRIBUTION_OUTCOMES.filter(
  // eslint-disable-next-line security/detect-object-injection -- the outcome is one of DISTRIBUTION_OUTCOMES
  (outcome) => OUTCOME_RULES[outcome].handsOver,
);

/**
 * The outcome a row records when it gives `units` of the `left` units an application still waits
 * for (tree planting gives saplings by number): the rest of what was approved hands it over, fewer
 * leave it waiting for the rest.
 */
export function unitsOutcome(units: number, left: number): 'distributed' | 'partial' {
  return units >= left ? 'distributed' : 'partial';
}

/**
 * Whether the application still waits for its package after a row with this outcome: a whole
 * package handed over ends the wait, and so does a reported death or relocation, which the office
 * decides; every other outcome, a partly given package included, leaves it waiting.
 */
export function keepsWaiting(outcome: DistributionOutcome): boolean {
  // eslint-disable-next-line security/detect-object-injection -- the outcome is one of DISTRIBUTION_OUTCOMES
  const rule = OUTCOME_RULES[outcome];
  return !rule.status && (!rule.handsOver || rule.items);
}
