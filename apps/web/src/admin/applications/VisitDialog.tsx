import { toEnglishDigits, visitRecommendation, type VisitRecommendation } from '@css/shared';
import { Dialog, Form, FormTextField, RadioGroup, Text } from '@/ui';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { uuidv7 } from '@css/shared';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { PhotosDialog } from '../PhotosDialog';
import { recordVisit } from './applications-api';

/** The slot and kind a visit's photos go under, on the visit's activity. */
const VISIT_PHOTO = 'visit_photo';

/** The number typed in a field, or none while it is empty or no whole number. */
const numberOf = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

/**
 * What the visit asks: what was found and the recommendation; on tree planting also the photos
 * that follow (one to ten) and, with an approval, the saplings recommended.
 */
function visitSchema(countsUnits: boolean) {
  return z
    .object({
      recommendation: visitRecommendation,
      comment: z.string().trim().min(1).max(2000),
      units: z.string(),
      photoCount: z.string(),
    })
    .superRefine((v, ctx) => {
      if (!countsUnits) return;
      const photos = numberOf(v.photoCount);
      if (photos === null || photos < 1 || photos > 10)
        ctx.addIssue({
          code: 'custom',
          path: ['photoCount'],
          message: 'validation.photo_count_range',
        });
      const units = numberOf(v.units);
      if (v.recommendation === 'approve' && (units === null || units < 1 || units > 100_000))
        ctx.addIssue({ code: 'custom', path: ['units'], message: 'validation.saplings_range' });
    });
}
type VisitFields = z.infer<ReturnType<typeof visitSchema>>;

/**
 * An official's field visit: what they found and their recommendation, sent once under its own
 * client id so a resent visit stays one visit; the photos follow on the visit's activity. On tree
 * planting it names how many photos follow and, with an approval, the saplings it recommends.
 */
export function VisitDialog({
  applicationId,
  countsUnits = false,
  onClose,
  onRecorded,
}: {
  applicationId: string;
  /** The session counts saplings (tree planting). */
  countsUnits?: boolean;
  onClose: () => void;
  /** The visit is in: the page reads the record again. */
  onRecorded: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit');
  const tc = useTranslations('common');
  const [clientUuid] = useState(() => uuidv7());
  const [activityId, setActivityId] = useState<string | null>(null);
  const schema = useMemo(() => visitSchema(countsUnits), [countsUnits]);
  const form = useForm<VisitFields>({
    resolver: useSchemaResolver(schema),
    defaultValues: { recommendation: undefined, comment: '', units: '', photoCount: '1' },
    reValidateMode: 'onSubmit',
  });
  const typed = useWatch({ control: form.control });
  const ready = schema.safeParse(typed).success;
  const pending = form.formState.isSubmitting;

  const send = async ({ recommendation, comment, units, photoCount }: VisitFields) => {
    try {
      const made = await recordVisit(applicationId, {
        clientUuid,
        recommendation,
        comment: comment.trim(),
        ...(countsUnits
          ? {
              photoCount: Number(photoCount),
              ...(recommendation === 'approve' ? { recommendedUnits: Number(units) } : {}),
            }
          : {}),
      });
      setActivityId(made.data.activityId);
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    await onRecorded();
  };

  if (activityId)
    return <VisitPhotosDialog activityId={activityId} onClose={onClose} onSent={onRecorded} />;
  return (
    <Dialog
      title={t('dialog.title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={t('dialog.send')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={!ready}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('dialog.title')}
        error={form.formState.errors.root?.server?.message}
      >
        <Controller
          control={form.control}
          name="recommendation"
          render={({ field }) => (
            <RadioGroup
              label={t('dialog.question')}
              options={visitRecommendation.options.map((value) => ({
                value,
                label: t(`recommendation.${value}`),
              }))}
              value={field.value ?? ''}
              onChange={(value) => field.onChange(value as VisitRecommendation)}
            />
          )}
        />
        {countsUnits && typed.recommendation === 'approve' ? (
          <FormTextField
            name="units"
            label={t('dialog.units')}
            hint={t('dialog.units_hint')}
            required
            inputMode="numeric"
            maxLength={6}
            normalize={digitsOnly}
          />
        ) : null}
        <FormTextField
          name="comment"
          rows={4}
          label={t('dialog.comment')}
          hint={t('dialog.comment_hint')}
          maxLength={2000}
          required
        />
        {countsUnits ? (
          <FormTextField
            name="photoCount"
            label={t('dialog.photo_count')}
            hint={t('dialog.photo_count_hint')}
            required
            inputMode="numeric"
            maxLength={2}
            normalize={digitsOnly}
          />
        ) : null}
        <Text tone="muted">{countsUnits ? t('dialog.note_units') : t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}

/** The photos of a recorded visit, uploaded to its activity by the official who made it. */
export function VisitPhotosDialog({
  activityId,
  onClose,
  onSent,
}: {
  activityId: string;
  onClose: () => void;
  /** Every photo is in: the page reads the record again. */
  onSent: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit');
  return (
    <PhotosDialog
      kind={VISIT_PHOTO}
      entityType="activity"
      entityId={activityId}
      texts={{
        title: t('photos.title'),
        field: t('photos.field'),
        hint: t('photos.hint'),
        failed: t('photos.failed'),
      }}
      onClose={onClose}
      onSent={onSent}
    />
  );
}
