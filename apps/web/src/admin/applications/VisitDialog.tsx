import { visitRecommendation, type VisitRecommendation } from '@css/shared';
import { maxSizeOf } from '@css/shared/files';
import {
  Alert,
  Button,
  Dialog,
  FileUpload,
  Form,
  FormTextField,
  RadioGroup,
  Stack,
  Text,
  type UploadState,
} from '@/ui';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { uuidv7 } from '@css/shared';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { useFileUpload } from '../../lib/use-file-upload';
import { DialogActions } from '../DialogActions';
import { recordVisit } from './applications-api';

/** The slot and kind a visit's photos go under, on the visit's activity. */
const VISIT_PHOTO = 'visit_photo';
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const PHOTO_LIMIT = maxSizeOf(VISIT_PHOTO, 'image/jpeg') ?? undefined;
/** The most photos one visit takes from this dialog. */
const VISIT_PHOTOS_MAX = 10;
const SENT: ReadonlySet<UploadState> = new Set(['ready', 'quarantined']);
const STOPPED: ReadonlySet<UploadState> = new Set(['failed', 'rejected']);

const VISIT_FIELDS = z.object({
  recommendation: visitRecommendation,
  comment: z.string().trim().min(1).max(2000),
});
type VisitFields = z.infer<typeof VISIT_FIELDS>;

/**
 * An official's field visit: what they found and their recommendation, sent once under its own
 * client id so a resent visit stays one visit; the photos follow on the visit's activity.
 */
export function VisitDialog({
  applicationId,
  onClose,
  onRecorded,
}: {
  applicationId: string;
  onClose: () => void;
  /** The visit is in: the page reads the record again. */
  onRecorded: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit');
  const tc = useTranslations('common');
  const [clientUuid] = useState(() => uuidv7());
  const [activityId, setActivityId] = useState<string | null>(null);
  const form = useForm<VisitFields>({
    resolver: useSchemaResolver(VISIT_FIELDS),
    defaultValues: { recommendation: undefined, comment: '' },
    reValidateMode: 'onSubmit',
  });
  const ready = VISIT_FIELDS.safeParse(useWatch({ control: form.control })).success;
  const pending = form.formState.isSubmitting;

  const send = async ({ recommendation, comment }: VisitFields) => {
    try {
      const made = await recordVisit(applicationId, {
        clientUuid,
        recommendation,
        comment: comment.trim(),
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
        <FormTextField
          name="comment"
          rows={4}
          label={t('dialog.comment')}
          hint={t('dialog.comment_hint')}
          maxLength={2000}
          required
        />
        <Text tone="muted">{t('dialog.note')}</Text>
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
  const tc = useTranslations('common.action');
  const upload = useFileUpload({
    kind: VISIT_PHOTO,
    entityType: 'activity',
    entityId: activityId,
    slot: VISIT_PHOTO,
    source: 'gallery',
  });
  const sent = upload.items.length > 0 && upload.items.every((i) => SENT.has(i.state));
  const stopped = upload.items.some((i) => STOPPED.has(i.state));
  // the page hands a new callback on each drawing; the record is read again once per finished
  // batch, never on every drawing, which would cancel each read before it lands
  const latest = useRef(onSent);
  useEffect(() => {
    latest.current = onSent;
  });
  useEffect(() => {
    if (sent) void latest.current();
  }, [sent]);
  return (
    <Dialog
      title={t('photos.title')}
      size="small"
      open
      onClose={onClose}
      fullScreenOnPhone
      actions={
        <Button variant="secondary" onClick={onClose}>
          {tc('close')}
        </Button>
      }
    >
      <Stack gap={2}>
        {stopped && <Alert tone="warning">{t('photos.failed')}</Alert>}
        <FileUpload
          label={t('photos.field')}
          hint={t('photos.hint')}
          value={upload.items}
          onAdd={upload.add}
          onRemove={upload.remove}
          onRetry={upload.retry}
          source="camera_or_gallery"
          accept={PHOTO_TYPES}
          maxSize={PHOTO_LIMIT}
          multiple
          maxFiles={VISIT_PHOTOS_MAX}
        />
      </Stack>
    </Dialog>
  );
}
