import { uuidv7 } from '@css/shared';
import { PROGRESS_LIMITS } from '@css/shared/construction';
import { maxSizeOf } from '@css/shared/files';
import { isoDateInDhaka } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Dialog,
  FileUpload,
  Form,
  FormDateField,
  Stack,
  type UploadState,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import {
  emptyProgress,
  progressFields,
  type ProgressValues,
  progressWords,
} from '../../features/construction/progress-fields';
import { ProgressFields } from '../../features/construction/ProgressFields';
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
  const form = useForm<ProgressValues>({
    resolver: useSchemaResolver(progressFields(opened.needsProblem)),
    defaultValues: emptyProgress(today),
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

  const send = async (values: ProgressValues) => {
    const photoCount = upload.items.length;
    const photoMissing = values.outcome === 'stage_done' && photoCount === 0;
    setNoPhoto(photoMissing);
    if (photoMissing) return;
    try {
      const after = await recordProgress(house.applicationId, {
        clientUuid,
        stage: opened.stage.key,
        outcome: values.outcome,
        on: values.on,
        photoCount,
        ...progressWords(values, tellsProblem),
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
            <ProgressFields form={form} types={types.data?.types ?? []} tellsProblem={tellsProblem}>
              <FormDateField name="on" label={t('dialog.day')} max={today} required />
            </ProgressFields>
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
