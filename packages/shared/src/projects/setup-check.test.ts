import { describe, expect, it } from 'vitest';
import { setupCheck, type SetupInput } from './setup-check.js';

const input = (fundSources: SetupInput['fundSources']): SetupInput => ({
  name: { bn: 'শীতবস্ত্র', en: 'Winter clothing' },
  year: 2026,
  workflowKey: 'distribution',
  applyFrom: '2026-12-01',
  applyTo: '2026-12-31',
  perVolunteerLimit: 20,
  limitRequired: true,
  costPerBeneficiary: '1500.00',
  targetBeneficiaries: 10,
  fundSources,
  areaCount: 1,
  components: [],
  rules: null,
  dawahEnabled: false,
  publishedForm: true,
});
const fundItems = (fundSources: SetupInput['fundSources']) =>
  setupCheck(input(fundSources)).filter((item) => item.startsWith('fund_sources'));

describe('the fund of a project to activate', () => {
  it('asks for exactly one fund', () => {
    expect(fundItems([])).toEqual(['fund_sources']);
    expect(
      fundItems([
        { source: 'zakat', amount: '10000.00' },
        { source: 'sadaqah', amount: '5000.00' },
      ]),
    ).toEqual(['fund_sources']);
  });

  it('asks the fund to equal the planned budget', () => {
    expect(fundItems([{ source: 'zakat', amount: '15000.00' }])).toEqual([]);
    expect(fundItems([{ source: 'zakat', amount: '14999.99' }])).toEqual(['fund_sources_total']);
  });
});
