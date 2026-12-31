import type { AnswerValue } from '@css/shared';
import { formatDecimal, formatTaka } from '@css/shared/format';
import { type ComputedValue, type FormField, resultLabelOf } from '@css/shared/forms';
import { type Locale, localized } from '@css/shared/i18n';

/**
 * A calculated answer as text, the same on the form and wherever the answer is read: yes or no, a
 * number with the decimals its calculation rounds to (two when it sets none), a text result by its
 * label in the reader's language, and an amount in taka.
 */
export function computedText(
  field: FormField,
  value: ComputedValue | undefined,
  locale: Locale,
  yes: string,
  no: string,
): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? yes : no;
  if (typeof value === 'number') return formatDecimal(value, field.calculation?.round ?? 2, locale);
  const result = resultLabelOf(field, value);
  if (result) return localized(result, locale);
  // an amount comes as its decimal text
  const amount = Number(value);
  return value.trim() !== '' && Number.isFinite(amount) ? formatTaka(amount, locale) : value;
}

/** A money answer in taka, as the form shows it while it is typed. */
export const moneyText = (value: Extract<AnswerValue, { t: 'money' }>, locale: Locale): string =>
  formatTaka(Number(value.v), locale);
