import { describe, expect, it } from 'vitest';
import { DISTRIBUTION_OUTCOMES, OUTCOME_RULES } from './outcomes.js';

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
    const handing = DISTRIBUTION_OUTCOMES.filter((o) => OUTCOME_RULES[o].handsOver);
    expect(handing.sort()).toEqual(['distributed', 'partial']);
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

  it('count a damaged package in the damaged cell and nothing else there', () => {
    const damaging = DISTRIBUTION_OUTCOMES.filter((o) => OUTCOME_RULES[o].damages);
    expect(damaging).toEqual(['damaged']);
  });
});
