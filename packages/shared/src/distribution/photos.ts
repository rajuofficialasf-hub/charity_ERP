import type { z } from 'zod';
import type { photoRule } from '../jsonb/component-settings.js';
import { type DistributionOutcome, OUTCOME_RULES } from './outcomes.js';

export type PhotoRule = z.infer<typeof photoRule>;

/**
 * The photos one distribution row needs before its application may complete: `own` photos on
 * the row itself, and whether the volunteer's group photo of that day must exist.
 */
export interface PhotoNeeds {
  own: number;
  group: boolean;
}

const NONE: PhotoNeeds = { own: 0, group: false };

/**
 * What the project's photo rule asks of a row: door to door one photo of the beneficiary, a
 * gathered distribution the day's group photo, "both" the two. A damaged package always needs a
 * photo of the damage. A row that hands nothing over needs none. A distribution project has no
 * application kinds, so a rule set per kind asks each beneficiary's own photo, the stricter
 * reading.
 */
export function photosNeeded(rule: PhotoRule, outcome: DistributionOutcome): PhotoNeeds {
  // eslint-disable-next-line security/detect-object-injection -- the outcome is one of DISTRIBUTION_OUTCOMES
  const outcomeRule = OUTCOME_RULES[outcome];
  if (outcomeRule.damages) return { own: 1, group: false };
  if (!outcomeRule.handsOver) return NONE;
  switch (rule) {
    case 'group':
      return { own: 0, group: true };
    case 'both':
      return { own: 1, group: true };
    case 'individual':
    case 'per_application_type':
      return { own: 1, group: false };
  }
}

/** Whether the photos on the server cover what the row needs. */
export function photosComplete(needs: PhotoNeeds, have: PhotoNeeds): boolean {
  return have.own >= needs.own && (!needs.group || have.group);
}
