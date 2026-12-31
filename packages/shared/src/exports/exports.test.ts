import { describe, expect, it } from 'vitest';
import { bn, en } from '../i18n/catalogue.js';
import { translate } from '../i18n/translate.js';
import {
  columnsOf,
  EXPORT_LIMITS,
  EXPORT_LISTS,
  exportRequestSchema,
  isFinanceList,
  orderColumns,
  questionColumnId,
  unknownColumns,
} from './index.js';

const request = (over: Record<string, unknown> = {}) => ({
  kind: 'beneficiaries',
  format: 'xlsx',
  columns: ['name', 'mobile'],
  filters: { q: 'রহিম' },
  ...over,
});

describe('an export request', () => {
  it('takes a list, a format, the chosen columns and the list’s filters', () => {
    expect(exportRequestSchema.parse(request())).toEqual(request());
  });

  it('is refused without a column, with an unknown kind or format, or with too many columns', () => {
    expect(exportRequestSchema.safeParse(request({ columns: [] })).success).toBe(false);
    expect(exportRequestSchema.safeParse(request({ kind: 'parcels' })).success).toBe(false);
    expect(exportRequestSchema.safeParse(request({ format: 'docx' })).success).toBe(false);
    const many = Array.from({ length: EXPORT_LIMITS.maxColumns + 1 }, (_, i) => `c${i}`);
    expect(exportRequestSchema.safeParse(request({ columns: many })).success).toBe(false);
    expect(exportRequestSchema.safeParse(request({ columns: ['name', 'name'] })).success).toBe(
      false,
    );
  });

  it('needs the project of an application list and a donor list, and no project for the others', () => {
    const project = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01';
    expect(
      exportRequestSchema.safeParse(request({ kind: 'donors', columns: ['name'] })).success,
    ).toBe(false);
    expect(
      exportRequestSchema.safeParse(
        request({ kind: 'donors', columns: ['name'], projectId: project }),
      ).success,
    ).toBe(true);
    expect(exportRequestSchema.safeParse(request({ kind: 'applications' })).success).toBe(false);
    expect(
      exportRequestSchema.safeParse(
        request({
          kind: 'applications',
          columns: ['app_no'],
          projectId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01',
        }),
      ).success,
    ).toBe(true);
    expect(
      exportRequestSchema.safeParse(request({ projectId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01' }))
        .success,
    ).toBe(false);
  });
});

describe('the column catalogues', () => {
  it('name one share of a donor’s animal in the singular in English', () => {
    expect(
      translate('en', 'exports.file.donor_animal', { animal: 'Goat-1', shares: 1, count: '1' }),
    ).toBe('Goat-1 (1 share)');
    expect(
      translate('en', 'exports.file.donor_animal', { animal: 'Cow-1', shares: 3, count: '3' }),
    ).toBe('Cow-1 (3 shares)');
  });

  it('mark every column of the donor list as the donors’ own data', () => {
    expect(columnsOf('donors').map((c) => c.cls)).toEqual(
      columnsOf('donors').map(() => 'donor.data'),
    );
    expect(columnsOf('donors').length).toBeGreaterThan(0);
  });

  it('list the on-screen columns of each list in the order the list shows them', () => {
    const onScreen = (kind: Parameters<typeof columnsOf>[0]) =>
      columnsOf(kind)
        .filter((c) => c.onScreen)
        .map((c) => c.id);
    expect(onScreen('volunteers')).toEqual(['name', 'area', 'projects', 'state', 'category']);
    expect(onScreen('beneficiaries')).toEqual([
      'name',
      'ben_no',
      'father',
      'area',
      'help_count',
      'status',
    ]);
    expect(onScreen('applications')).toEqual([
      'app_no',
      'person',
      'score',
      'area',
      'status',
      'submitted',
      'waiting',
    ]);
  });

  it('mark every identity, bank, rating and official column with its protected class', () => {
    const classOf = (kind: Parameters<typeof columnsOf>[0], id: string) =>
      columnsOf(kind).find((c) => c.id === id)?.cls;
    expect(classOf('volunteers', 'nid')).toBe('volunteer.identity');
    expect(classOf('volunteers', 'bank_account_number')).toBe('volunteer.bank');
    expect(classOf('volunteers', 'category')).toBe('volunteer.rating');
    expect(classOf('beneficiaries', 'nid')).toBe('beneficiary.nid');
    expect(classOf('beneficiaries', 'birth_reg')).toBe('beneficiary.nid');
    expect(classOf('beneficiaries', 'help_count')).toBe('beneficiary.application_history');
    expect(classOf('beneficiaries', 'max_helps_in_year')).toBe('beneficiary.application_history');
    expect(classOf('beneficiaries', 'mobile')).toBe('beneficiary.contact');
    // whose number it is leaves a file only where the number does
    expect(classOf('beneficiaries', 'mobile_owner')).toBe('beneficiary.contact');
    expect(classOf('beneficiaries', 'mobile_owner_name')).toBe('beneficiary.contact');
    expect(classOf('applications', 'score')).toBe('application.official_section');
    expect(classOf('beneficiaries', 'name')).toBeNull();
    // a claimant's bank details are the volunteer's, as on the volunteer list
    expect(classOf('expense_claims', 'bank_account_number')).toBe('volunteer.bank');
    expect(classOf('expense_claims', 'claimant')).toBeNull();
  });

  it('give every column a header in both languages', () => {
    for (const kind of EXPORT_LISTS)
      for (const column of columnsOf(kind)) {
        const [, , list, id] = column.header.split('.');
        const pick = (messages: typeof bn) =>
          (messages.exports.column as Record<string, Record<string, string>>)[list!]?.[id!];
        expect(pick(bn), `${kind}.${column.id} bn`).toBeTruthy();
        expect(pick(en), `${kind}.${column.id} en`).toBeTruthy();
      }
  });

  it('name a form question by its key, and know which ids they are', () => {
    expect(questionColumnId('family_size')).toBe('q:family_size');
    expect(
      unknownColumns('applications', ['app_no', 'q:family_size', 'nope'], ['family_size']),
    ).toEqual(['nope']);
    expect(unknownColumns('volunteers', ['q:family_size'], [])).toEqual(['q:family_size']);
  });
});

describe('the kind of a column', () => {
  it('writes codes, dates, numbers and yes-or-no as such, and the rest as text', () => {
    const kindOf = (kind: Parameters<typeof columnsOf>[0], id: string) =>
      columnsOf(kind).find((c) => c.id === id)?.kind;
    expect(kindOf('volunteers', 'state')).toBe('coded');
    expect(kindOf('volunteers', 'date_of_birth')).toBe('date');
    expect(kindOf('volunteers', 'blocked')).toBe('flag');
    expect(kindOf('beneficiaries', 'age')).toBe('number');
    expect(kindOf('applications', 'submitted')).toBe('datetime');
    expect(kindOf('applications', 'person')).toBe('text');
  });

  it('writes the money of the finance lists as amounts and their states as codes', () => {
    const kindOf = (kind: Parameters<typeof columnsOf>[0], id: string) =>
      columnsOf(kind).find((c) => c.id === id)?.kind;
    for (const id of ['planned', 'spent', 'used', 'remaining', 'expense_claimed', 'expense_paid'])
      expect(kindOf('budgets', id), id).toBe('money');
    expect(kindOf('expense_claims', 'total')).toBe('money');
    expect(kindOf('payments', 'paid_on')).toBe('date');
    expect(kindOf('vouchers', 'status')).toBe('coded');
  });
});

describe('the finance lists', () => {
  it('are the four money lists and the money by fund source, and none of the others', () => {
    expect(EXPORT_LISTS.filter(isFinanceList)).toEqual([
      'budgets',
      'expense_claims',
      'payments',
      'vouchers',
      'fund_sources',
    ]);
    expect(isFinanceList('volunteers')).toBe(false);
  });

  it('keep the volunteers’ operational expenses as columns of their own', () => {
    expect(columnsOf('budgets').map((c) => c.id)).toEqual(
      expect.arrayContaining(['spent', 'expense_claimed', 'expense_paid']),
    );
    expect(columnsOf('budgets').some((c) => c.id === 'total')).toBe(false);
  });
});

describe('the column order of a file', () => {
  it('puts the list’s columns first, then the details, then the questions in the form’s order', () => {
    const chosen = ['q:income', 'mobile', 'status', 'q:family_size', 'person', 'stage', 'app_no'];
    expect(orderColumns('applications', chosen, ['family_size', 'income'])).toEqual([
      'app_no',
      'person',
      'status',
      'stage',
      'q:family_size',
      'q:income',
    ]);
  });

  it('keeps a beneficiary list in its catalogue order whatever order the ticks came in', () => {
    expect(orderColumns('beneficiaries', ['nid', 'mobile', 'name', 'status'], [])).toEqual([
      'name',
      'status',
      'mobile',
      'nid',
    ]);
  });
});
