import { describe, expect, it } from 'vitest';
import { budgetsPerUnit, fromPaisa, plannedBudgetPaisa } from './budget.js';

describe('a budget per unit', () => {
  it('is the budget of tree planting only', () => {
    expect(budgetsPerUnit('open_application_visit')).toBe(true);
    for (const key of ['distribution', 'construction', 'advance_voucher', null, undefined])
      expect(budgetsPerUnit(key)).toBe(false);
  });

  it('plans 40 saplings at 25.00 as 1,000.00', () => {
    expect(fromPaisa(plannedBudgetPaisa('25.00', 40)!)).toBe('1000.00');
  });
});
