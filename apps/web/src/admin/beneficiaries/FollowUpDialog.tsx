import { uuidv7 } from '@css/shared';
import { maxSizeOf } from '@css/shared/files';
import { Alert, Button, Dialog, FileUpload, Form, FormTextField, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { useFileUpload } from '../../lib/use-file-upload';
import { DialogActions } from '../DialogActions';
import { type FollowUp, recordFollowUp } from './beneficiaries-api';

/** The kind and slot of a follow-up's photo. */
export const FOLLOW_UP_PHOTO = 'followup_photo';
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const FIELDS = z.object({
  remarks: z.string().trim().min(1, 'validation.required').max(2000),
});

/**
 * An official's follow-up of a beneficiary: a comment, and a photo if they took one. The server
 * sets the day and the project. One press saves both, the comment first and then its photo; a photo
 * that fails stays here to try again, with the comment already kept. One client id is kept while
 * the dialog is open, so a second press records the follow-up once.
 */
export function FollowUpDialog({
  beneficiaryId,
  withPhoto,
  onClose,
  onRecorded,
  onPhoto,
}: {
  beneficiaryId: string;
  /** The person has a project, whose photo it can be. */
  withPhoto: boolean;
  onClose: () => void;
  /** The comment is in. */
  onRecorded: () => void;
  /** Its photo is in. */
  onPhoto: () => void;
}) {
  const t = useTranslations('admin.beneficiaries.profile.follow_up');
  const tc = useTranslations('common');
  const [clientUuid] = useState(() => uuidv7());
  const [made, setMade] = useState<FollowUp | null>(null);
  const upload = useFileUpload({
    kind: FOLLOW_UP_PHOTO,
    entityType: 'followup_evaluation',
    // the photo waits for the follow-up it belongs to, and only one of a project takes it
    entityId: made?.project ? made.id : null,
    slot: FOLLOW_UP_PHOTO,
    source: 'gallery',
    onUploaded: () => {
      onPhoto();
      onClose();
    },
  });
  const form = useForm<z.input<typeof FIELDS>>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: { remarks: '' },
    reValidateMode: 'onSubmit',
  });
  const photo = upload.items[0];
  const stopped = photo?.state === 'failed' || photo?.state === 'rejected';
  // a person no project knows has no place for a photo: the comment is kept and says so
  const noPlace = made !== null && !made.project && photo !== undefined;
  const pending =
    form.formState.isSubmitting || (made !== null && photo !== undefined && !stopped && !noPlace);

  const send = async ({ remarks }: z.input<typeof FIELDS>) => {
    let saved: FollowUp;
    try {
      saved = await recordFollowUp(beneficiaryId, { clientUuid, remarks: remarks.trim() });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    onRecorded();
    if (upload.items.length === 0) onClose();
    else setMade(saved);
  };

  return (
    <Dialog
      title={t('dialog.title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        made ? (
          <Button variant="secondary" onClick={onClose} disabled={pending}>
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
        {made ? (
          <>
            <Alert tone={stopped || noPlace ? 'warning' : 'info'}>
              {noPlace ? t('dialog.no_place') : stopped ? t('dialog.photo_failed') : t('saved')}
            </Alert>
            <Text>{made.remarks}</Text>
          </>
        ) : (
          <Form
            form={form}
            onSubmit={send}
            label={t('dialog.title')}
            error={form.formState.errors.root?.server?.message}
          >
            <FormTextField
              name="remarks"
              rows={4}
              maxLength={2000}
              required
              label={t('remarks')}
              hint={t('dialog.remarks_hint')}
            />
          </Form>
        )}
        {noPlace || !withPhoto ? null : (
          <FileUpload
            label={t('dialog.photo')}
            hint={t('photos.hint')}
            value={upload.items}
            onAdd={upload.add}
            onRemove={upload.remove}
            onRetry={upload.retry}
            source="camera_or_gallery"
            accept={PHOTO_TYPES}
            maxSize={maxSizeOf(FOLLOW_UP_PHOTO, 'image/jpeg') ?? undefined}
            maxFiles={1}
          />
        )}
      </Stack>
    </Dialog>
  );
}
