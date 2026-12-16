import { PROGRESS_LIMITS, PROGRESS_OUTCOMES, type ProgressOutcome } from '@css/shared/construction';
import { type Bilingual, type Locale, localized } from '@css/shared/i18n';
import { ISSUE_LIMITS } from '@css/shared/issues';
import { FormSelectField, FormTextField, RadioGroup } from '@/ui';
import type { ReactNode } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import type { ProgressValues } from './progress-fields';

/**
 * The fields of one update of a house, the same for the office and the phone: how the stage goes,
 * the problem of a stuck one, and a comment. `children` stand before the comment (the day).
 */
export function ProgressFields({
  form,
  outcomes = PROGRESS_OUTCOMES,
  types,
  tellsProblem,
  children,
}: {
  form: UseFormReturn<ProgressValues>;
  outcomes?: readonly ProgressOutcome[];
  types: readonly { code: string; label: Bilingual }[];
  tellsProblem: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('construction.progress');
  const locale = useLocale() as Locale;
  return (
    <>
      <Controller
        control={form.control}
        name="outcome"
        render={({ field }) => (
          <RadioGroup
            label={t('dialog.question')}
            options={outcomes.map((value) => ({ value, label: t(`outcome.${value}`) }))}
            value={field.value}
            onChange={(value) => field.onChange(value as ProgressOutcome)}
          />
        )}
      />
      {tellsProblem ? (
        <>
          <FormSelectField
            name="typeCode"
            label={t('dialog.problem_type')}
            options={types.map((x) => ({ value: x.code, label: localized(x.label, locale) }))}
            required
          />
          <FormTextField
            name="description"
            label={t('dialog.problem')}
            hint={t('dialog.problem_hint')}
            rows={3}
            maxLength={ISSUE_LIMITS.description}
            required
          />
        </>
      ) : null}
      {children}
      <FormTextField
        name="comment"
        label={t('dialog.comment')}
        rows={2}
        maxLength={PROGRESS_LIMITS.comment}
      />
    </>
  );
}
