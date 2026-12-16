import { uuidv7 } from '@css/shared';
import { PROGRESS_LIMITS, PROGRESS_OUTCOMES, type ProgressOutcome } from '@css/shared/construction';
import { maxSizeOf } from '@css/shared/files';
import { isoDateInDhaka } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { ISSUE_LIMITS } from '@css/shared/issues';
import {
  Alert,
  Button,
  Dialog,
  FileUpload,
  Form,
  FormDateField,
  FormSelectField,
  FormTextField,
  RadioGroup,
  Stack,
  type UploadState,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import {
  HOUSE_PHOTO,
  type HouseProgress,
  type HouseStage,
  recordProgress,
} from '../../features/construction/progress-api';
import { ISSUES_KEY, issueSummary } from '../../features/issues/issues-api';
import { useAuth } from '../../lib/auth';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { useFileUpload } from '../../lib/use-file-upload';
import { DialogActions } from '../DialogActions';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const SENT: ReadonlySet<UploadState> = new Set(['ready', 'quarantined']);
const STOPPED: ReadonlySet<UploadState> = new Set(['failed', 'rejected']);

const FIELDS = z.object({
  outcome: z.enum(PROGRESS_OUTCOMES),
  on: z.iso.date(),
  comment: z.string().trim().max(PROGRESS_LIMITS.comment),
  typeCode: z.string(),
  description: z.string().trim().max(ISSUE_LIMITS.description),
});
/** A stuck stage tells its problem, unless an earlier one still waits for its solution. */
const FIELDS_WITH_PROBLEM = FIELDS.superRefine((values, ctx) => {
  if (values.outcome !== 'blocked') return;
  for (const field of ['typeCode', 'description'] as const)
    // eslint-disable-next-line security/detect-object-injection -- one of the two names above
    if (!values[field])
      ctx.addIssue({ code: 'custom', path: [field], message: 'validation.required' });
});
type Fields = z.infer<typeof FIELDS>;

/**
 * An official writes the day's progress of a house for the stage it stands at: going on, done
 * with a photo, or stuck with its problem. The update is sent first and its photos follow; a
 * photo that fails stays here to try again, with the update already kept.
 */
export function ProgressDialog({
  house,
  stage,
  projectId,
  onSaved,
  onClose,
}: {
  house: HouseProgress;
  stage: HouseStage;
  projectId: string;
  /** The update is in, and again once its photos are: the page reads the house again. */
  onSaved: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('construction.progress');
  const te = useTranslations('errors.validation');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const { me } = useAuth();
  // what the dialog was opened for: the house moves on under it once the update is in
  const [opened] = useState({ stage, needsProblem: !house.stuckIssueOpen });
  const [clientUuid] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const [updateId, setUpdateId] = useState<string | null>(null);
  const [noPhoto, setNoPhoto] = useState(false);
  const form = useForm<Fields>({
    resolver: useSchemaResolver(opened.needsProblem ? FIELDS_WITH_PROBLEM : FIELDS),
    defaultValues: {
      outcome: 'in_progress',
      on: today,
      comment: '',
      typeCode: '',
      description: '',
    },
    reValidateMode: 'onSubmit',
  });
  const outcome = useWatch({ control: form.control, name: 'outcome' });
  const tellsProblem = outcome === 'blocked' && opened.needsProblem;
  const types = useQuery({
    queryKey: [...ISSUES_KEY, projectId, 'summary'],
    queryFn: () => issueSummary(projectId),
    enabled: tellsProblem,
  });
  const upload = useFileUpload({
    kind: HOUSE_PHOTO,
    entityType: 'activity',
    // the photos wait for the update they belong to
    entityId: updateId,
    slot: HOUSE_PHOTO,
    source: 'gallery',
  });
  const stopped = upload.items.some((i) => STOPPED.has(i.state));
  const allSent = updateId !== null && upload.items.every((i) => SENT.has(i.state));
  const pending = form.formState.isSubmitting || (updateId !== null && !stopped && !allSent);

  const close = () => {
    if (updateId) onSaved();
    onClose();
  };
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (allSent) latest.current();
  }, [allSent]);

  const send = async (values: Fields) => {
    const photoCount = upload.items.length;
    setNoPhoto(values.outcome === 'stage_done' && photoCount === 0);
    if (values.outcome === 'stage_done' && photoCount === 0) return;
    try {
      const after = await recordProgress(house.applicationId, {
        clientUuid,
        stage: opened.stage.key,
        outcome: values.outcome,
        on: values.on,
        photoCount,
        ...(values.comment.trim() ? { comment: values.comment.trim() } : {}),
        ...(tellsProblem
          ? { issue: { typeCode: values.typeCode, description: values.description.trim() } }
          : {}),
      });
      onSaved();
      const own = after.updates.find(
        (u) => u.stage === opened.stage.key && u.by?.userId === me?.id && !u.withdrawn,
      );
      if (photoCount && own) setUpdateId(own.id);
      else onClose();
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
    }
  };

  const title = t('dialog.title', { stage: localized(opened.stage.label, locale) });
  return (
    <Dialog
      title={title}
      size="small"
      open
      onClose={close}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        updateId ? (
          <Button variant="secondary" onClick={close} disabled={pending}>
            {tc('action.close')}
          </Button>
        ) : (
          <DialogActions
            cancelLabel={tc('action.cancel')}
            onCancel={onClose}
            submitLabel={t('dialog.send')}
            onSubmit={() => void form.handleSubmit(send)()}
            pending={pending}
          />
        )
      }
    >
      <Stack gap={3}>
        {updateId ? (
          <Alert tone={stopped ? 'warning' : 'info'}>
            {stopped ? t('dialog.photo_failed') : t('dialog.photos_going')}
          </Alert>
        ) : (
          <Form
            form={form}
            onSubmit={send}
            label={title}
            error={form.formState.errors.root?.server?.message}
          >
            <Controller
              control={form.control}
              name="outcome"
              render={({ field }) => (
                <RadioGroup
                  label={t('dialog.question')}
                  options={PROGRESS_OUTCOMES.map((value) => ({
                    value,
                    label: t(`outcome.${value}`),
                  }))}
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
                  options={(types.data?.types ?? []).map((x) => ({
                    value: x.code,
                    label: localized(x.label, locale),
                  }))}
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
            <FormDateField name="on" label={t('dialog.day')} max={today} required />
            <FormTextField
              name="comment"
              label={t('dialog.comment')}
              rows={2}
              maxLength={PROGRESS_LIMITS.comment}
            />
          </Form>
        )}
        {noPhoto && upload.items.length === 0 ? (
          <Alert tone="error">{te('stage_photo')}</Alert>
        ) : null}
        <FileUpload
          label={t('dialog.photos')}
          hint={outcome === 'stage_done' ? t('dialog.photos_needed') : t('dialog.photos_hint')}
          value={upload.items}
          onAdd={upload.add}
          onRemove={upload.remove}
          onRetry={upload.retry}
          source="camera_or_gallery"
          accept={PHOTO_TYPES}
          maxSize={maxSizeOf(HOUSE_PHOTO, 'image/jpeg') ?? undefined}
          multiple
          maxFiles={PROGRESS_LIMITS.photos}
        />
      </Stack>
    </Dialog>
  );
}
