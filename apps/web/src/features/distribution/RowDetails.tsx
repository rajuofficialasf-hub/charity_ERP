import {
  type DistributionOutcome,
  OUTCOME_RULES,
  type PackageItem,
  REPORTED_STATUSES,
  type ReportedStatus,
  ROW_PHOTOS_MAX,
} from '@css/shared/distribution';
import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Button, CheckboxGroup, DateField, IconButton, RadioGroup, Text, TextField } from '@/ui';
import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { RowPhoto } from '../../offline/distribution-store';

/** What the person chose for one application, before the save. */
export interface RowDraft {
  outcome: DistributionOutcome;
  reason: string;
  laterDate: string;
  /** The codes of the package's items the person received, for a partial package. */
  items: string[];
  status: ReportedStatus | null;
  photos: RowPhoto[];
}

export const emptyDraft = (outcome: DistributionOutcome): RowDraft => ({
  outcome,
  reason: '',
  laterDate: '',
  items: [],
  status: null,
  photos: [],
});

/** The field a row's problem belongs to, as the row's schema names it, or the photos. */
export type RowField = 'reason' | 'laterDate' | 'items' | 'status' | 'photos';
export type RowErrors = Partial<Record<RowField, string>>;

/**
 * One photo of the row as a small preview: its address is made and let go inside one effect, so
 * a second run of the effect makes it again.
 */
function PhotoThumb({ blob, alt }: { blob: Blob; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={image} alt={alt} />;
}

/** The row's photos as small previews, each with its own button to let it go. */
function PhotoThumbs({
  photos,
  onRemove,
}: {
  photos: readonly RowPhoto[];
  onRemove: (index: number) => void;
}) {
  const t = useTranslations('distribution.today');
  const locale = useLocale() as Locale;
  return (
    <ul className="distribution-photo-thumbs">
      {photos.map((photo, index) => {
        const n = formatCount(index + 1, locale);
        return (
          // the photos have no id of their own on the phone yet; their place names them
          <li key={index}>
            <PhotoThumb blob={photo.blob} alt={t('photo_alt', { n })} />
            <IconButton
              label={t('remove_photo', { n })}
              icon="close"
              size="small"
              onClick={() => onRemove(index)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The details one outcome asks of a row: the reason, the day the person will come, the items of a
 * partial package, what became of the person, and the photos its rule asks.
 */
export function RowDetails({
  draft,
  photosNeeded,
  packageItems,
  today,
  errors,
  onChange,
  onTakePhoto,
  onClear,
}: {
  draft: RowDraft;
  /** The row's own photos the project's rule asks. */
  photosNeeded: number;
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
            {t('take_photo')}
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
