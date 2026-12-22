import { describe, expect, it } from 'vitest';
import { applicationCostPaisa, budgetsPerUnit, fromPaisa, plannedBudgetPaisa } from './budget.js';

describe('a budget per unit', () => {
  it('is the budget of tree planting only', () => {
    expect(budgetsPerUnit('open_application_visit')).toBe(true);
    for (const key of ['distribution', 'construction', 'advance_voucher', null, undefined])
      expect(budgetsPerUnit(key)).toBe(false);
  });

  it('plans 40 saplings at 25.00 as 1,000.00', () => {
    expect(fromPaisa(plannedBudgetPaisa('25.00', 40)!)).toBe('1000.00');
  });

  it('costs an approval of 40 saplings at 25.00 as 1,000.00, and nothing before a number', () => {
    expect(fromPaisa(applicationCostPaisa('25.00', true, 40))).toBe('1000.00');
    expect(applicationCostPaisa('25.00', true, null)).toBe(0n);
    expect(applicationCostPaisa('25.00', true, 0)).toBe(0n);
  });

  it('costs any other application its cost per beneficiary, whatever number it carries', () => {
    expect(fromPaisa(applicationCostPaisa('25.00', false, null))).toBe('25.00');
    expect(fromPaisa(applicationCostPaisa('25.00', false, 40))).toBe('25.00');
    expect(applicationCostPaisa(null, false, null)).toBe(0n);
    expect(applicationCostPaisa('0.00', true, 40)).toBe(0n);
  });
});
