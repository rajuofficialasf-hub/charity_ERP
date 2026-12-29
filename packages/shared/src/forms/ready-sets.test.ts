import { describe, expect, it } from 'vitest';
import { definitionWith, TODAY } from '../../test/forms-fixture.js';
import { UNIT_FORM_QUESTIONS } from '../projects/setup-check.js';
import { ZAKAT_TOTAL_KEYS } from '../workflow/zakat.js';
import {
  type Answer,
  catalogueReadyWords as say,
  checkDefinition,
  evaluate,
  READY_WORDING_NAMES,
  readySection,
  readySections,
} from './index.js';

const keysOf = (set: Parameters<typeof readySection>[0]) =>
  readySection(set, say).fields.map((f) => f.fieldKey);
const money = (fieldKey: string, v: string): Answer => ({ fieldKey, value: { t: 'money', v } });

// The parts of a form whose keys the system reads, added in the builder beside the library.
describe('the fixed questions', () => {
  it('carry the zakat totals and the tree planting kind and saplings under their fixed keys', () => {
    expect(keysOf('zakat_assessment')).toEqual(
      expect.arrayContaining([
        ZAKAT_TOTAL_KEYS.totalAssets,
        ZAKAT_TOTAL_KEYS.totalDebts,
        ZAKAT_TOTAL_KEYS.netAssets,
        'loan_total',
      ]),
    );
    expect(keysOf('tree_planting')).toEqual([
      UNIT_FORM_QUESTIONS.kind,
      'institution_name',
      UNIT_FORM_QUESTIONS.units,
    ]);
  });

  it('publish on an application form, each part and both together', () => {
    const publishing = { publishing: true, kind: 'beneficiary_application' } as const;
    for (const section of readySections(say))
      expect(checkDefinition(definitionWith([], [section]), publishing)).toEqual([]);
    expect(checkDefinition(definitionWith([], readySections(say)), publishing)).toEqual([]);
  });

  it('compute the zakat totals and the suggestion against the nisab', () => {
    const definition = definitionWith([], [readySection('zakat_assessment', say)]);
    const answers = [
      money('zakat_cash', '30000'),
      money('zakat_bank_deposit', '20000'),
      money('zakat_debts', '5000'),
      money('loan_total', '3000'),
    ];
    const { computed } = evaluate(definition, answers, { today: TODAY, nisabValue: '60000' });
    expect(computed).toMatchObject({
      [ZAKAT_TOTAL_KEYS.totalAssets]: '50000.00',
      [ZAKAT_TOTAL_KEYS.totalDebts]: '8000.00',
      [ZAKAT_TOTAL_KEYS.netAssets]: '42000.00',
      // below the nisab: the person does not owe zakat
      zakat_status_suggestion: false,
    });
  });

  it('ask the institution’s name only for an institution, with the system’s two kinds', () => {
    const section = readySection('tree_planting', say);
    const kind = section.fields.find((f) => f.fieldKey === UNIT_FORM_QUESTIONS.kind)!;
    expect(kind.options?.map((o) => o.code)).toEqual([
      'educational_institution',
      'personal_garden',
    ]);
    expect(kind.required).toBe(true);
    const definition = definitionWith([], [section]);
    const shown = (v: string) =>
      evaluate(definition, [{ fieldKey: UNIT_FORM_QUESTIONS.kind, value: { t: 'radio', v } }], {
        today: TODAY,
      }).fields.institution_name!.visible;
    expect(shown('educational_institution')).toBe(true);
    expect(shown('personal_garden')).toBe(false);
  });
});

describe('the wording of the fixed questions', () => {
  it('has every text in both languages in the catalogue', () => {
    for (const name of READY_WORDING_NAMES) {
      const words = say(name);
      expect(words.bn, name).not.toBe(name);
      expect(words.en, name).not.toBe(name);
    }
  });
});
