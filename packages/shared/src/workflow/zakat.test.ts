import { describe, expect, it } from 'vitest';
import { zakatDecisionSchema, zakatProposal } from './zakat.js';

describe('the zakat proposal', () => {
  it('proposes eligible below the nisab and not eligible from the nisab up', () => {
    expect(zakatProposal('59999.99', '60000.00')).toBe('eligible');
    expect(zakatProposal('60000', '60000.00')).toBe('not_eligible');
    expect(zakatProposal(75000.5, '60000.00')).toBe('not_eligible');
    // debts larger than the assets leave the person below any nisab
    expect(zakatProposal(-1200, '60000.00')).toBe('eligible');
  });

  it('proposes nothing while the net assets or the nisab are missing', () => {
    expect(zakatProposal(null, '60000.00')).toBeNull();
    expect(zakatProposal('', '60000.00')).toBeNull();
    expect(zakatProposal('1000', null)).toBeNull();
    expect(zakatProposal('not a number', '60000.00')).toBeNull();
  });
});

describe('the zakat decision request', () => {
  it('takes eligible or not eligible with an optional comment', () => {
    expect(zakatDecisionSchema.parse({ decision: 'eligible' })).toEqual({
      decision: 'eligible',
      comment: null,
    });
    expect(zakatDecisionSchema.parse({ decision: 'not_eligible', comment: '  জমি আছে ' })).toEqual({
      decision: 'not_eligible',
      comment: 'জমি আছে',
    });
    expect(zakatDecisionSchema.parse({ decision: 'eligible', comment: '   ' }).comment).toBeNull();
  });

  it('refuses another value, an unknown key and a comment over 1,000 characters', () => {
    expect(zakatDecisionSchema.safeParse({ decision: 'maybe' }).success).toBe(false);
    expect(zakatDecisionSchema.safeParse({ decision: 'eligible', by: 'x' }).success).toBe(false);
    expect(
      zakatDecisionSchema.safeParse({ decision: 'eligible', comment: 'ক'.repeat(1001) }).success,
    ).toBe(false);
  });
});
