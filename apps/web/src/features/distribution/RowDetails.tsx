import {
  type DistributionOutcome,
  OUTCOME_RULES,
  type PackageItem,
  REPORTED_STATUSES,
  type ReportedStatus,
  ROW_PHOTOS_MAX,
} from '@css/shared/distribution';
import { formatCount } from '@css/shared/format';
import { toEnglishDigits } from '@css/shared';
import { type Locale, localized } from '@css/shared/i18n';
import { Button, CheckboxGroup, DateField, RadioGroup, Text, TextField } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import { PhotoThumbs } from '../../components/PhotoThumbs';
import type { RowPhoto } from '../../offline/distribution-store';

/** What the person chose for one application, before the save. */
export interface RowDraft {
  outcome: DistributionOutcome;
  reason: string;
  laterDate: string;
  /** The codes of the package's items the person received, for a partial package. */
  items: string[];
  status: ReportedStatus | null;
  /** On work counted in units: how many were given or damaged, as typed. */
  units: string;
  photos: RowPhoto[];
}

export const emptyDraft = (outcome: DistributionOutcome, units = ''): RowDraft => ({
  outcome,
  reason: '',
  laterDate: '',
  items: [],
  status: null,
  units,
  photos: [],
});

/** The field a row's problem belongs to, as the row's schema names it, or the photos. */
export type RowField = 'reason' | 'laterDate' | 'items' | 'status' | 'units' | 'photos';

/**
 * Whether an outcome takes a number on work counted in units: a row that hands over what is left
 * (or a part of it), or damages some.
 */
export const takesUnits = (outcome: DistributionOutcome) => {
  const rule = OUTCOME_RULES[outcome];
  return (rule.handsOver && !rule.items) || rule.damages;
};

/** The words of a tree planting row's photo, by the kind of the place. */
export type SaplingPhoto = 'group' | 'garden' | 'other';
export const saplingPhotoOf = (kindCode: string | null): SaplingPhoto =>
  kindCode === 'educational_institution'
    ? 'group'
    : kindCode === 'personal_garden'
      ? 'garden'
      : 'other';

/** The whole number typed, or none while the field is empty. */
export const unitsTyped = (text: string): number | null =>
  /^\d+$/.test(text) ? Number(text) : null;
export type RowErrors = Partial<Record<RowField, string>>;

/**
 * The details one outcome asks of a row: the reason, the day the person will come, the items of a
 * partial package, what became of the person, on tree planting the saplings given or damaged, and
 * the photos its rule asks.
 */
export function RowDetails({
  draft,
  photosNeeded,
  packageItems,
  countsUnits = false,
  unitsLeft = null,
  photo = null,
  today,
  errors,
  onChange,
  onTakePhoto,
  onClear,
}: {
  draft: RowDraft;
  /** The row's own photos the project's rule asks. */
  photosNeeded: number;
  /** The work is counted in units (saplings), so a row that gives or damages asks its number. */
  countsUnits?: boolean;
  /** On work counted in units, how many the application still waits for, when it is known. */
  unitsLeft?: number | null;
  /** On tree planting, the words of the row's photo by the kind of the place. */
  photo?: SaplingPhoto | null;
  packageItems: readonly PackageItem[];
  today: string;
  errors: RowErrors;
  onChange: (next: RowDraft) => void;
  onTakePhoto: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('distribution.today');
  const ts = useTranslations('distribution.status');
  const locale = useLocale() as Locale;
  const rule = OUTCOME_RULES[draft.outcome];
  const set = (change: Partial<RowDraft>) => onChange({ ...draft, ...change });
  const taken = draft.photos.length;
  const asksUnits = countsUnits && takesUnits(draft.outcome);
  const typed = unitsTyped(draft.units);
  // a number below what is left says how many wait for a later day
  const unitsHint =
    rule.handsOver && typed !== null && typed > 0 && typed < (unitsLeft ?? 0)
      ? t('units_wait', { count: formatCount((unitsLeft ?? 0) - typed, locale) })
      : t('units_left', { count: formatCount(unitsLeft ?? 0, locale) });
  const full = taken >= ROW_PHOTOS_MAX;
  const takenText =
    taken >= photosNeeded
      ? taken > 1
        ? t('photos_taken', { count: formatCount(taken, locale) })
        : t('photo_taken')
      : t('photos_count', { count: formatCount(taken, locale) });
  return (
    <div className="distribution-row-details">
      {rule.reason !== 'none' && (
        <TextField
          label={rule.reason === 'required' ? t('reason') : t('reason_optional')}
          required={rule.reason === 'required'}
          value={draft.reason}
          onChange={(reason) => set({ reason })}
          error={errors.reason}
          rows={2}
        />
      )}
      {rule.laterDate && (
        <DateField
          label={t('later_date')}
          required
          min={today}
          value={draft.laterDate}
          onChange={(laterDate) => set({ laterDate })}
          error={errors.laterDate}
        />
      )}
      {rule.items && (
        <CheckboxGroup
          label={t('items')}
          required
          options={packageItems.map((p) => ({ value: p.code, label: localized(p.label, locale) }))}
          value={draft.items}
          onChange={(items) => set({ items })}
          error={errors.items}
        />
      )}
      {asksUnits && (
        <TextField
          label={rule.handsOver ? t('units_given') : t('units_damaged')}
          required
          inputMode="numeric"
          maxLength={6}
          value={draft.units}
          onChange={(value) => set({ units: toEnglishDigits(value).replace(/[^0-9]/g, '') })}
          error={errors.units}
          {...(unitsLeft === null ? {} : { hint: unitsHint })}
        />
      )}
      {rule.status && (
        <RadioGroup
          label={t('status')}
          required
          options={REPORTED_STATUSES.map((s) => ({ value: s, label: ts(s) }))}
          value={draft.status}
          onChange={(status) => set({ status: status as ReportedStatus })}
          error={errors.status}
        />
      )}
      {photosNeeded > 0 && (
        <div className="distribution-photo-line">
          <Button
            variant="secondary"
            size="small"
            startIcon="camera"
            onClick={onTakePhoto}
            disabled={full}
          >
            {photo ? t('take_sapling_photo', { kind: photo }) : t('take_photo')}
          </Button>
          <Text tone={errors.photos ? 'error' : 'muted'} size="small">
            {errors.photos ?? takenText}
          </Text>
          {full && (
            <Text tone="muted" size="small">
              {t('photo_limit', { count: formatCount(ROW_PHOTOS_MAX, locale) })}
            </Text>
          )}
        </div>
      )}
      {photosNeeded > 0 && taken > 0 && (
        <PhotoThumbs
          photos={draft.photos}
          onRemove={(index) => set({ photos: draft.photos.filter((_, i) => i !== index) })}
        />
      )}
      <div>
        <Button variant="text" size="small" onClick={onClear}>
          {t('clear')}
        </Button>
      </div>
    </div>
  );
}
