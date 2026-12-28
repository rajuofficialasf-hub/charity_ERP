import type { Locale } from '@css/shared/i18n';
import type { AnimalOnPhone } from '../../api/schemas/sync';

/** The place of an animal's Qurbani in the reader's language, the union first. */
export function spotName(spot: AnimalOnPhone['spot'], locale: Locale): string | null {
  if (!spot) return null;
  const names = [spot.union, spot.upazila, spot.district]
    .filter((p) => p !== null)
    .map((p) => (locale === 'bn' ? p.nameBn : p.nameEn));
  return names.length ? names.join(', ') : null;
}
