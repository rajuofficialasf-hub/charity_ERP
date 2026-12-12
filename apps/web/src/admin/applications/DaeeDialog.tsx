import { Alert, Dialog, Form, LoadingState, RadioGroup, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import {
  assignDaee,
  daeeCandidates,
  type DaeeCandidate,
  type OfficeApplication,
} from './applications-api';

const FIELDS = z.object({ volunteerUserId: z.string().min(1, 'validation.required') });
type DaeeFields = z.infer<typeof FIELDS>;

/**
 * The choice of the family's Local দায়ী among the project's দায়ী volunteers of the area, each
 * with their kind, gender and the families they teach now. A দায়ী the beneficiary may not take
 * (a woman takes only a woman) is shown but cannot be chosen, with the reason in their line. The
 * choice is sent under the version the page read.
 */
export function DaeeDialog({
  application: a,
  etag,
  current,
  onClose,
  onDone,
}: {
  application: OfficeApplication;
  etag: string;
  /** The দায়ী teaching the family now, chosen at the start. */
  current: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('applications.office.daee');
  const tc = useTranslations('common');
  const candidates = useQuery({
    queryKey: ['daee-candidates', a.projectId, a.id],
    queryFn: () => daeeCandidates(a.projectId, a.id),
    // a দায়ী's gender, families and work change elsewhere: the list is dropped when the dialog
    // closes, so every opening waits for the current one instead of offering an old choice
    gcTime: 0,
  });
  const form = useForm<DaeeFields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: { volunteerUserId: current ?? '' },
    reValidateMode: 'onSubmit',
  });
  const chosen = useWatch({ control: form.control, name: 'volunteerUserId' });
  const pending = form.formState.isSubmitting;

  const send = async ({ volunteerUserId }: DaeeFields) => {
    try {
      await assignDaee(a.id, etag, volunteerUserId);
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    onDone();
  };

  const line = (d: DaeeCandidate) =>
    [
      d.name,
      t(`type.${d.type}`),
      t(`gender.${d.gender ?? 'unknown'}`),
      d.current ? t('dialog.current') : t('dialog.families', { count: d.activeCount }),
      ...(d.allowed ? [] : [t('dialog.female_only')]),
    ].join(' · ');

  const list = candidates.data ?? [];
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
          disabled={!chosen || chosen === current}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('dialog.title')}
        error={form.formState.errors.root?.server?.message}
      >
        {candidates.isPending ? (
          <LoadingState />
        ) : candidates.isError ? (
          <Alert tone="error">{tc('state.error.text')}</Alert>
        ) : list.length === 0 ? (
          <Alert tone="info">{t('dialog.empty')}</Alert>
        ) : (
          <Controller
            control={form.control}
            name="volunteerUserId"
            render={({ field, fieldState }) => (
              <RadioGroup
                label={t('dialog.question')}
                options={list.map((d) => ({
                  value: d.userId,
                  label: line(d),
                  disabled: !d.allowed,
                }))}
                value={field.value || null}
                onChange={field.onChange}
                error={fieldState.error?.message}
              />
            )}
          />
        )}
        <Text tone="muted">{t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}
