import { UNIT_FORM_QUESTIONS } from '../projects/setup-check.js';
import { ZAKAT_TOTAL_KEYS } from '../workflow/zakat.js';
import { conditionSchema, exprSchema, type Expr } from '../jsonb/form-logic.js';
import type { FormField, FormSection } from './definition.js';
import type { LibraryField, LibraryOption } from './library.js';
import { fieldFromLibrary } from './template.js';

/**
 * The fixed questions: the parts of a form whose keys the system reads, so they come with the
 * system and are added in the builder beside the library, also while the question library is
 * empty. Their keys never change; their texts may. The zakat assessment carries the three totals
 * the office's assessment and the approving আলেম's decision read (`ZAKAT_TOTAL_KEYS`), and the
 * tree planting application the kind and the saplings a session counting units keeps on the
 * application (`UNIT_FORM_QUESTIONS`). The texts are bilingual data, as the form library's are
 * (docs/MASTER_SPEC.md, the zakat assessment and the tree planting form).
 */

const money = (key: string, bn: string, en: string): LibraryField => ({
  key,
  type: 'money',
  bn,
  en,
});
const calc = (key: string, bn: string, en: string, expr: Expr): LibraryField => ({
  key,
  type: 'calculation',
  bn,
  en,
  settings: { calculation: { expr: exprSchema.parse(expr) } },
});
const f = (field: string): Expr => ({ field });
const add = (...args: Expr[]): Expr => ({ op: 'add', args });

/** The total of a person's loans, which the zakat debts count; also asked in the loans part. */
export const LOAN_TOTAL_FIELD: LibraryField = money(
  'loan_total',
  'মোট ঋণের পরিমাণ',
  'Total loan amount',
);

/** The questions of the zakat assessment in their order, the three totals among them. */
export const ZAKAT_FIELDS: LibraryField[] = [
  money('zakat_cash', 'নগদ অর্থ', 'Cash in hand'),
  money(
    'zakat_bank_deposit',
    'ব্যাংক/আর্থিক প্রতিষ্ঠানে জমা',
    'Bank or financial institution deposits',
  ),
  { key: 'gold_amount', type: 'decimal', bn: 'স্বর্ণের পরিমাণ (আনা)', en: 'Gold (ana)' },
  { key: 'gold_carat', type: 'number', bn: 'স্বর্ণের ক্যারেট', en: 'Gold carat' },
  money('gold_price_per_ana', 'স্বর্ণের প্রতি আনার বাজারমূল্য', 'Gold market price per ana'),
  calc('gold_value', 'স্বর্ণের মোট মূল্য', 'Total value of gold', {
    op: 'mul',
    args: [f('gold_amount'), f('gold_price_per_ana')],
  }),
  { key: 'silver_amount', type: 'decimal', bn: 'রৌপ্যের পরিমাণ (আনা)', en: 'Silver (ana)' },
  { key: 'silver_carat', type: 'number', bn: 'রৌপ্যের ক্যারেট', en: 'Silver carat' },
  money('silver_price_per_ana', 'রৌপ্যের প্রতি আনার বাজারমূল্য', 'Silver market price per ana'),
  calc('silver_value', 'রুপার মোট মূল্য', 'Total value of silver', {
    op: 'mul',
    args: [f('silver_amount'), f('silver_price_per_ana')],
  }),
  money(
    'zakat_savings_certificates',
    'সঞ্চয়পত্র/বন্ড/ডিবেঞ্চার/ট্রেজারি বিলের ক্রয়মূল্য',
    'Savings certificates, bonds, debentures and treasury bills (purchase value)',
  ),
  money(
    'zakat_stock_goods',
    'বিক্রয়ের জন্য স্টকে রাখা পণ্য ও কাঁচামালের বিক্রয়মূল্য',
    'Goods and raw material held for sale (sale value)',
  ),
  money('zakat_receivables', 'অন্যের কাছে পাওনা টাকা', 'Money owed to you'),
  money(
    'zakat_rent_crop_income',
    'ভাড়া বা অতিরিক্ত ফসল থেকে বার্ষিক আয়',
    'Yearly income from rent or surplus crops',
  ),
  money(
    'zakat_land_for_sale',
    'বিক্রির উদ্দেশ্যে কেনা জমির বর্তমান মূল্য',
    'Current value of land bought for resale',
  ),
  money(
    'zakat_security_deposit',
    'জামানত/সিকিউরিটি মানি হিসেবে দেওয়া ফেরতযোগ্য অর্থ',
    'Refundable security deposits',
  ),
  money(
    'zakat_debts',
    'চিকিৎসা/সাংসারিক/একান্ত প্রয়োজনে নেওয়া ঋণ, অনাদায়ী দেনমোহর, বকেয়া বিল ও খরচ',
    'Debts for treatment or household needs, unpaid dower, outstanding bills',
  ),
  calc(
    ZAKAT_TOTAL_KEYS.totalAssets,
    'মোট সম্পদ',
    'Total assets',
    add(
      f('zakat_cash'),
      f('zakat_bank_deposit'),
      f('gold_value'),
      f('silver_value'),
      f('zakat_savings_certificates'),
      f('zakat_stock_goods'),
      f('zakat_receivables'),
      f('zakat_rent_crop_income'),
      f('zakat_land_for_sale'),
      f('zakat_security_deposit'),
    ),
  ),
  calc(
    ZAKAT_TOTAL_KEYS.totalDebts,
    'মোট দেনা',
    'Total debts',
    add(f('zakat_debts'), f(LOAN_TOTAL_FIELD.key)),
  ),
  calc(ZAKAT_TOTAL_KEYS.netAssets, 'নিট সম্পদ', 'Net assets', {
    op: 'sub',
    args: [f(ZAKAT_TOTAL_KEYS.totalAssets), f(ZAKAT_TOTAL_KEYS.totalDebts)],
  }),
  calc(
    'zakat_status_suggestion',
    'জাকাতের অবস্থা (সিস্টেমের প্রস্তাব)',
    'Zakat status (system suggestion)',
    { op: 'compare_gte', args: [f(ZAKAT_TOTAL_KEYS.netAssets), { setting: 'nisab_value' }] },
  ),
];

/** The kinds of a tree planting application; the system reads these codes. */
export const APPLICATION_KIND_OPTIONS: LibraryOption[] = [
  {
    code: 'educational_institution',
    label_bn: 'শিক্ষাপ্রতিষ্ঠান',
    label_en: 'Educational institution',
  },
  { code: 'personal_garden', label_bn: 'ব্যক্তিগত বাগান', label_en: 'Personal garden' },
];

/**
 * The questions of a tree planting application: its kind (the options come from the admin's list
 * where the library places it, and the system's two kinds in the builder's fixed part), the
 * institution's name, and the saplings asked.
 */
export const TREE_PLANTING_FIELDS: LibraryField[] = [
  {
    key: UNIT_FORM_QUESTIONS.kind,
    type: 'radio',
    bn: 'আবেদনের ধরন',
    en: 'Kind of application',
    settings: { options_from_reference_list: 'application_kind_default' },
  },
  {
    key: 'institution_name',
    type: 'short_text',
    bn: 'প্রতিষ্ঠানের নাম',
    en: 'Name of the institution',
  },
  {
    key: UNIT_FORM_QUESTIONS.units,
    type: 'number',
    bn: 'কয়টি চারা চান?',
    en: 'How many saplings are wanted?',
    settings: { validation: { min: 1, max: 100000 } },
  },
];

/** The names of the fixed parts. */
export const READY_SETS = ['zakat_assessment', 'tree_planting'] as const;
export type ReadySet = (typeof READY_SETS)[number];

const titleOf = (set: ReadySet) =>
  set === 'zakat_assessment'
    ? { bn: 'যাকাত মূল্যায়ন', en: 'Zakat assessment' }
    : { bn: 'বৃক্ষরোপণের আবেদন', en: 'Tree planting application' };

const kindOptions = () => APPLICATION_KIND_OPTIONS;

/** One fixed part as a form section, ready to add: its questions with their fixed keys. */
export function readySection(set: ReadySet): FormSection {
  const fields: FormField[] =
    set === 'zakat_assessment'
      ? [...ZAKAT_FIELDS.slice(0, -4), LOAN_TOTAL_FIELD, ...ZAKAT_FIELDS.slice(-4)].flatMap(
          (field) => fieldFromLibrary(field, { key: field.key, required: false }, kindOptions),
        )
      : TREE_PLANTING_FIELDS.flatMap((field) =>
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
            kindOptions,
          ),
        );
  // they are the system's questions, not rows of the seeded library
  return {
    key: set,
    title: titleOf(set),
    visibility: 'volunteer',
    condition: null,
    fields: fields.map((field) => ({ ...field, libraryFieldKey: null })),
  };
}

/** Every fixed part, in the order the builder shows them. */
export const readySections = (): FormSection[] => READY_SETS.map(readySection);
