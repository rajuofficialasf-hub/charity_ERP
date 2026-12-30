import { donorPhotoNoteSchema, PHOTO_NOTE_MAX } from '@css/shared/qurbani';
import { Dialog, Form, FormTextField } from '@/ui';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import { showFailure, useSchemaResolver } from '../../../lib/form-schema';
import { DialogActions } from '../../DialogActions';
import { type Donor, writePhotoNote } from './qurbani-api';

interface NoteFields {
  text: string;
}

/**
 * Why the photos of a donor's animals could not reach them, written or changed under the version
 * the list read; once it is written the close of the session no longer waits for this donor. A
 * donor somebody changed meanwhile is refused and the list is read again.
 */
export function PhotoNoteDialog({
  donor,
  onClose,
  onDone,
  onStale,
}: {
  donor: Donor;
  onClose: () => void;
  onDone: (donor: Donor) => void;
  /** The donor changed since the list was read: the list reads it again. */
  onStale: () => void;
}) {
  const t = useTranslations('admin.projects.qurbani.note_dialog');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  const title = t('title', { name: donor.name });
  const form = useForm<NoteFields>({
    resolver: useSchemaResolver(donorPhotoNoteSchema),
    defaultValues: { text: donor.photoNote?.text ?? '' },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;
  const send = async (values: NoteFields) => {
    let written: Donor;
    try {
      written = await writePhotoNote(donor, donorPhotoNoteSchema.parse(values));
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.status === 412) {
        form.setError('root.server', { message: t('stale') });
        onStale();
        return;
      }
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(written);
  };

  return (
    <Dialog
      title={title}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={t('save')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={title}
        error={form.formState.errors.root?.server?.message}
      >
        <FormTextField
          name="text"
          rows={3}
          label={t('field')}
          hint={t('hint')}
          required
          maxLength={PHOTO_NOTE_MAX}
        />
      </Form>
    </Dialog>
  );
}
