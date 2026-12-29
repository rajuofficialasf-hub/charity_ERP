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

describe('the application form of a session that counts saplings', () => {
  const treeInput = (keys: string[] | undefined): SetupInput => ({
    ...input([{ source: 'sadaqah', amount: '15000.00' }]),
    workflowKey: 'open_application_visit',
    limitRequired: false,
    perVolunteerLimit: null,
    components: [{ componentKey: 'application_form', enabled: true, settings: {} }],
    ...(keys ? { publishedFormKeys: keys } : {}),
  });
  const formItems = (i: SetupInput) => setupCheck(i).filter((item) => item.startsWith('form'));

  it('asks the kind and the saplings wanted on the published form', () => {
    expect(formItems(treeInput(['nid_or_birth_reg', 'name']))).toEqual(['form_kind', 'form_units']);
    expect(formItems(treeInput(['application_kind']))).toEqual(['form_units']);
    expect(formItems(treeInput(['saplings_requested']))).toEqual(['form_kind']);
    expect(formItems(treeInput(['application_kind', 'saplings_requested']))).toEqual([]);
  });

  it('asks nothing of the questions on another workflow, or where they were not read', () => {
    expect(formItems({ ...treeInput([]), workflowKey: 'distribution' })).toEqual([]);
    expect(formItems(treeInput(undefined))).toEqual([]);
  });
});

describe('the application form of a session funded by zakat', () => {
  const TOTALS = ['zakat_total_assets', 'zakat_total_debts', 'zakat_net_assets'];
  const zakatInput = (source: string, keys: string[] | undefined, enabled = true): SetupInput => ({
    ...input([{ source, amount: '15000.00' }]),
    components: [{ componentKey: 'application_form', enabled, settings: {} }],
    ...(keys ? { publishedFormKeys: keys } : {}),
  });
  const formItems = (i: SetupInput) => setupCheck(i).filter((item) => item.startsWith('form'));

  it('asks the three zakat totals on the published form', () => {
    expect(formItems(zakatInput('zakat', ['nid_or_birth_reg', 'name']))).toEqual(['form_zakat']);
    expect(formItems(zakatInput('zakat', TOTALS.slice(0, 2)))).toEqual(['form_zakat']);
    expect(formItems(zakatInput('zakat', TOTALS))).toEqual([]);
  });

  it('asks nothing of another fund, without the form component, or where the keys were not read', () => {
    expect(formItems(zakatInput('sadaqah', []))).toEqual([]);
    expect(formItems(zakatInput('zakat', [], false))).toEqual([]);
    expect(formItems(zakatInput('zakat', undefined))).toEqual([]);
  });
});
