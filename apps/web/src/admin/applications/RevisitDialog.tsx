import { Dialog, Form, FormTextField, Text } from '@/ui';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { requestRevisit } from './applications-api';

const REVISIT_FIELDS = z.object({ comment: z.string().trim().min(1).max(2000) });
type RevisitFields = z.infer<typeof REVISIT_FIELDS>;

/**
 * The office asks for another field visit of a tree planting application, saying what to look at
 * again; the application's volunteer is told, and no approval passes until a new visit comes.
 */
export function RevisitDialog({
  applicationId,
  etag,
  onClose,
  onAsked,
}: {
  applicationId: string;
  etag: string;
  onClose: () => void;
  /** The request is in: the page reads the record again. */
  onAsked: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit.revisit');
  const tc = useTranslations('common');
  const form = useForm<RevisitFields>({
    resolver: useSchemaResolver(REVISIT_FIELDS),
    defaultValues: { comment: '' },
    reValidateMode: 'onSubmit',
  });
  const ready = REVISIT_FIELDS.safeParse(useWatch({ control: form.control })).success;
  const pending = form.formState.isSubmitting;

  const send = async ({ comment }: RevisitFields) => {
    try {
      await requestRevisit(applicationId, etag, comment.trim());
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    await onAsked();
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
        <FormTextField
          name="comment"
          rows={4}
          label={t('dialog.comment')}
          hint={t('dialog.comment_hint')}
          maxLength={2000}
          required
        />
        <Text tone="muted">{t('waits')}</Text>
      </Form>
    </Dialog>
  );
}
