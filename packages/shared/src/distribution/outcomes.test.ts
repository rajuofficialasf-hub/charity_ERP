import { describe, expect, it } from 'vitest';
import {
  DISTRIBUTION_OUTCOMES,
  HANDOVER_OUTCOMES,
  keepsWaiting,
  OUTCOME_RULES,
  unitsOutcome,
} from './outcomes.js';

describe('the outcomes of a distribution row', () => {
  it('are the ones a volunteer chooses on the day; not distributed is set only at the close', () => {
    expect([...DISTRIBUTION_OUTCOMES].sort()).toEqual(
      [
        'absent',
        'damaged',
        'deceased_relocated',
        'distributed',
        'later',
        'partial',
        'shortage',
      ].sort(),
    );
  });

  it('hand a package over only when it is distributed, wholly or in part', () => {
    expect([...HANDOVER_OUTCOMES].sort()).toEqual(['distributed', 'partial']);
  });

  it('leave the application waiting for its package unless it was handed over whole or reported gone', () => {
    const waiting = DISTRIBUTION_OUTCOMES.filter((o) => keepsWaiting(o));
    expect(waiting.sort()).toEqual(['absent', 'damaged', 'later', 'partial', 'shortage']);
    expect(keepsWaiting('distributed')).toBe(false);
    expect(keepsWaiting('deceased_relocated')).toBe(false);
  });

  it('ask a reason of an absence, a damage and a death or relocation', () => {
    const asking = DISTRIBUTION_OUTCOMES.filter((o) => OUTCOME_RULES[o].reason === 'required');
    expect(asking.sort()).toEqual(['absent', 'damaged', 'deceased_relocated']);
  });

  it('ask the items of a partial row, the date of a later one and the status of a death', () => {
    expect(OUTCOME_RULES.partial.items).toBe(true);
    expect(OUTCOME_RULES.later.laterDate).toBe(true);
    expect(OUTCOME_RULES.deceased_relocated.status).toBe(true);
    expect(OUTCOME_RULES.distributed.items || OUTCOME_RULES.distributed.laterDate).toBe(false);
  });

  it('leave an application waiting for the rest when fewer saplings are given than it waits for', () => {
    expect(unitsOutcome(25, 40)).toBe('partial');
    expect(keepsWaiting(unitsOutcome(25, 40))).toBe(true);
    expect(unitsOutcome(15, 15)).toBe('distributed');
    expect(keepsWaiting(unitsOutcome(15, 15))).toBe(false);
  });

  it('count a damaged package in the damaged cell and nothing else there', () => {
    const damaging = DISTRIBUTION_OUTCOMES.filter((o) => OUTCOME_RULES[o].damages);
    expect(damaging).toEqual(['damaged']);
  });
});
