import { toEnglishDigits } from '@css/shared';
import { formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { fromPaisa, isAmount, toPaisa } from '@css/shared/projects';

/** An amount as typed: digits and one point, English digits only. */
export const amountOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9.]/g, '');

/** An amount the API wrote as a decimal string, in taka with English digits. */
export const taka = (amount: string, locale: Locale) => formatTaka(Number(amount), locale);

/** The total of the amounts typed so far, the unfinished ones left out. */
export function typedTotal(items: readonly { amount: string }[]): string {
  let paisa = 0n;
  for (const item of items) {
    const amount = toEnglishDigits(item.amount.trim());
    if (isAmount(amount)) paisa += toPaisa(amount);
  }
  return fromPaisa(paisa);
}
