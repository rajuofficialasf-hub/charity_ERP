import { zakatDecisionValue, type ZakatDecisionValue } from '@css/shared';
import { Dialog, Form, FormTextField, RadioGroup, Text } from '@/ui';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { decideZakat } from './applications-api';

const ZAKAT_FIELDS = z.object({
  decision: zakatDecisionValue,
  comment: z.string().trim().max(1000),
});
type ZakatFields = z.infer<typeof ZAKAT_FIELDS>;

/**
 * The approving আলেম's zakat decision: eligible or not, with an optional comment, sent under the
 * version the page read. The choice starts at the earlier decision, else at the system's proposal.
 */
export function ZakatDialog({
  applicationId,
  etag,
  initial,
  onClose,
  onDone,
}: {
  applicationId: string;
  etag: string;
  initial: { decision: ZakatDecisionValue | null; comment: string | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('applications.office.zakat');
  const tc = useTranslations('common');
  const form = useForm<ZakatFields>({
    resolver: useSchemaResolver(ZAKAT_FIELDS),
    defaultValues: {
      decision: initial.decision ?? undefined,
      comment: initial.comment ?? '',
    },
    reValidateMode: 'onSubmit',
  });
  const ready = ZAKAT_FIELDS.safeParse(useWatch({ control: form.control })).success;
  const pending = form.formState.isSubmitting;

  const send = async ({ decision, comment }: ZakatFields) => {
    try {
      await decideZakat(applicationId, etag, {
        decision,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    onDone();
  };

  return (
    <Dialog
      title={t('dialog.title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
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
          name="decision"
          render={({ field }) => (
            <RadioGroup
              label={t('dialog.question')}
              options={zakatDecisionValue.options.map((value) => ({
                value,
                label: t(`choice.${value}`),
              }))}
              value={field.value ?? ''}
              onChange={(value) => field.onChange(value as ZakatDecisionValue)}
            />
          )}
        />
        <FormTextField
          name="comment"
          rows={3}
          label={t('dialog.comment')}
          hint={t('dialog.comment_hint')}
          maxLength={1000}
        />
        <Text tone="muted">{t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}
