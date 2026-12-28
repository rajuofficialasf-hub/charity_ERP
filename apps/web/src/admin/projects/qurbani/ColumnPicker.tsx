import type { DonorField } from '@css/shared/qurbani';
import { Alert, Button, SelectField, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

/**
 * The columns the import did not find by their names: each field asks which column of the sheet
 * holds it, from the sheet's own headers. The required ones must be chosen before the columns are
 * used; an optional one may stay unchosen.
 */
export function ColumnPicker({
  headers,
  missing,
  unmatched,
  pending,
  onApply,
}: {
  headers: readonly string[];
  /** Required fields not found. */
  missing: readonly DonorField[];
  /** Optional fields not found. */
  unmatched: readonly DonorField[];
  pending: boolean;
  onApply: (columns: Partial<Record<DonorField, number>>) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  // a Map, so a field's name is never a key of a plain object
  const [chosen, setChosen] = useState<ReadonlyMap<DonorField, number>>(new Map());
  const options = headers.map((header, i) => ({
    value: String(i),
    label: header.trim() || `#${i + 1}`,
  }));
  const ready = missing.every((field) => chosen.has(field));
  const picker = (field: DonorField, required: boolean) => (
    <SelectField
      key={field}
      label={t(`field.${field}`)}
      required={required}
      value={chosen.has(field) ? String(chosen.get(field)) : ''}
      options={options}
      onChange={(v) =>
        setChosen((prev) => {
          const next = new Map(prev);
          if (v === '') next.delete(field);
          else next.set(field, Number(v));
          return next;
        })
      }
    />
  );

  return (
    <Alert tone={missing.length ? 'warning' : 'info'} title={t('columns.title')}>
      <Stack gap={2}>
        {missing.length ? (
          <>
            <Text>{t('columns.hint')}</Text>
            <div className="donor-columns">{missing.map((f) => picker(f, true))}</div>
          </>
        ) : null}
        {unmatched.length ? (
          <>
            <Text>{t('columns.optional')}</Text>
            <div className="donor-columns">{unmatched.map((f) => picker(f, false))}</div>
          </>
        ) : null}
        <div>
          <Button
            variant="secondary"
            size="small"
            disabled={!ready || chosen.size === 0}
            loading={pending}
            onClick={() => onApply(Object.fromEntries(chosen))}
          >
            {t('columns.apply')}
          </Button>
        </div>
      </Stack>
    </Alert>
  );
}
