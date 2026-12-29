import { conditionSchema, exprSchema, type Expr } from '../jsonb/form-logic.js';
import { UNIT_FORM_QUESTIONS } from '../projects/setup-check.js';
import { ZAKAT_TOTAL_KEYS } from '../workflow/zakat.js';
import type { FormField, FormSection } from './definition.js';
import type { FieldType, LibraryField, LibraryOption } from './library.js';
import { fieldFromLibrary } from './template.js';

/**
 * The fixed questions: the parts of a form whose keys the system reads, so they come with the
 * system and are added in the builder beside the library, also while the question library is
 * empty. Their keys never change; their texts may. The zakat assessment carries the three totals
 * the office's assessment and the approving আলেম's decision read (`ZAKAT_TOTAL_KEYS`), and the
 * tree planting application the kind and the saplings a session counting units keeps on the
 * application (`UNIT_FORM_QUESTIONS`). The questions are those of docs/MASTER_SPEC.md (the zakat
 * assessment and the tree planting form).
 *
 * The texts are the starting wording in both languages, which the caller gives by name from the
 * catalogue (`forms.builder.ready.wording.<name>_bn` and `_en`), as the identity questions' are:
 * the question's key for a question, `option_<code>` for an option and `title_<part>` for a part.
 */
export type ReadyWords = (name: string) => { bn: string; en: string };

/** The names of the fixed parts. */
export const READY_SETS = ['zakat_assessment', 'tree_planting'] as const;
export type ReadySet = (typeof READY_SETS)[number];

/** A question of a fixed part without its texts. */
interface Shape {
  key: string;
  type: FieldType;
  expr?: Expr;
  settings?: LibraryField['settings'];
}

const f = (field: string): Expr => ({ field });
const money = (key: string): Shape => ({ key, type: 'money' });
const calc = (key: string, expr: Expr): Shape => ({ key, type: 'calculation', expr });

/** The total of a person's loans, which the zakat debts count; also asked in the loans part. */
const LOAN_TOTAL: Shape = money('loan_total');

/** The questions of the zakat assessment a person answers, in their order. */
const ZAKAT_INPUTS: Shape[] = [
  money('zakat_cash'),
  money('zakat_bank_deposit'),
  { key: 'gold_amount', type: 'decimal' },
  { key: 'gold_carat', type: 'number' },
  money('gold_price_per_ana'),
  calc('gold_value', { op: 'mul', args: [f('gold_amount'), f('gold_price_per_ana')] }),
  { key: 'silver_amount', type: 'decimal' },
  { key: 'silver_carat', type: 'number' },
  money('silver_price_per_ana'),
  calc('silver_value', { op: 'mul', args: [f('silver_amount'), f('silver_price_per_ana')] }),
  money('zakat_savings_certificates'),
  money('zakat_stock_goods'),
  money('zakat_receivables'),
  money('zakat_rent_crop_income'),
  money('zakat_land_for_sale'),
  money('zakat_security_deposit'),
  money('zakat_debts'),
];

/** What the assessment computes from them and the total loan: the three totals and the suggestion. */
const ZAKAT_TOTALS: Shape[] = [
  calc(ZAKAT_TOTAL_KEYS.totalAssets, {
    op: 'add',
    args: [
      'zakat_cash',
      'zakat_bank_deposit',
      'gold_value',
      'silver_value',
      'zakat_savings_certificates',
      'zakat_stock_goods',
      'zakat_receivables',
      'zakat_rent_crop_income',
      'zakat_land_for_sale',
      'zakat_security_deposit',
    ].map(f),
  }),
  calc(ZAKAT_TOTAL_KEYS.totalDebts, { op: 'add', args: [f('zakat_debts'), f(LOAN_TOTAL.key)] }),
  calc(ZAKAT_TOTAL_KEYS.netAssets, {
    op: 'sub',
    args: [f(ZAKAT_TOTAL_KEYS.totalAssets), f(ZAKAT_TOTAL_KEYS.totalDebts)],
  }),
  calc('zakat_status_suggestion', {
    op: 'compare_gte',
    args: [f(ZAKAT_TOTAL_KEYS.netAssets), { setting: 'nisab_value' }],
  }),
];

const ZAKAT: Shape[] = [...ZAKAT_INPUTS, ...ZAKAT_TOTALS];

/** The kinds of a tree planting application; the system reads these codes. */
export const APPLICATION_KIND_CODES = ['educational_institution', 'personal_garden'] as const;

/**
 * The questions of a tree planting application: its kind (from the admin's list where the
 * library places it), the institution's name, and the saplings asked.
 */
const TREE_PLANTING: Shape[] = [
  {
    key: UNIT_FORM_QUESTIONS.kind,
    type: 'radio',
    settings: { options_from_reference_list: 'application_kind_default' },
  },
  { key: 'institution_name', type: 'short_text' },
  {
    key: UNIT_FORM_QUESTIONS.units,
    type: 'number',
    settings: { validation: { min: 1, max: 100000 } },
  },
];

const libraryField = (shape: Shape, say: ReadyWords): LibraryField => {
  const words = say(shape.key);
  const settings = shape.expr
    ? { ...shape.settings, calculation: { expr: exprSchema.parse(shape.expr) } }
    : shape.settings;
  return {
    key: shape.key,
    type: shape.type,
    bn: words.bn,
    en: words.en,
    ...(settings ? { settings } : {}),
  };
};

/** The zakat assessment's questions as library fields, worded by `say`. */
export const zakatFields = (say: ReadyWords): LibraryField[] =>
  ZAKAT.map((shape) => libraryField(shape, say));

/** The total loan question as a library field, worded by `say`. */
export const loanTotalField = (say: ReadyWords): LibraryField => libraryField(LOAN_TOTAL, say);

/** The tree planting questions as library fields, worded by `say`. */
export const treePlantingFields = (say: ReadyWords): LibraryField[] =>
  TREE_PLANTING.map((shape) => libraryField(shape, say));

/** The system's kinds of a tree planting application as options, worded by `say`. */
export const applicationKindOptions = (say: ReadyWords): LibraryOption[] =>
  APPLICATION_KIND_CODES.map((code) => {
    const words = say(`option_${code}`);
    return { code, label_bn: words.bn, label_en: words.en };
  });

/** Every name `say` is asked for, so a caller can check its catalogue holds them all. */
export const READY_WORDING_NAMES: readonly string[] = [
  ...READY_SETS.map((set) => `title_${set}`),
  ...[...ZAKAT, LOAN_TOTAL, ...TREE_PLANTING].map((shape) => shape.key),
  ...APPLICATION_KIND_CODES.map((code) => `option_${code}`),
];

/** One fixed part as a form section, ready to add: its questions with their fixed keys. */
export function readySection(set: ReadySet, say: ReadyWords): FormSection {
  const kinds = () => applicationKindOptions(say);
  const fields: FormField[] =
    set === 'zakat_assessment'
      ? // the total loan goes right after the debts, before the totals that count it
        [...ZAKAT_INPUTS, LOAN_TOTAL, ...ZAKAT_TOTALS]
          .map((shape) => libraryField(shape, say))
          .flatMap((field) => fieldFromLibrary(field, { key: field.key, required: false }, kinds))
      : treePlantingFields(say).flatMap((field) =>
          fieldFromLibrary(
            field,
            {
              key: field.key,
              // the kind and the number are what the session keeps; the name only for an institution
              required: field.key !== 'institution_name',
              ...(field.key === 'institution_name'
                ? {
                    show_if: conditionSchema.parse({
                      field: UNIT_FORM_QUESTIONS.kind,
                      op: 'eq',
                      value: 'educational_institution',
                    }),
                  }
                : {}),
            },
            kinds,
          ),
        );
  // they are the system's questions, not rows of the seeded library
  return {
    key: set,
    title: say(`title_${set}`),
    visibility: 'volunteer',
    condition: null,
    fields: fields.map((field) => ({ ...field, libraryFieldKey: null })),
  };
}

/** Every fixed part, in the order the builder shows them. */
export const readySections = (say: ReadyWords): FormSection[] =>
  READY_SETS.map((set) => readySection(set, say));
