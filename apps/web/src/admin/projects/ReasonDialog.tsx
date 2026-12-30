import { formatDate } from '@css/shared/format';
import { Dialog, Form, FormDateField, FormTextField } from '@/ui';
import { type ReactNode, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../api/client';
import { useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';

/**
 * A reason of three letters at least, as the server requires; when the move asks for a new end
 * date, one later than the current end date; and when the close found the stock account
 * unbalanced, or returned money still out, the reason for that, three letters at least as well.
 */
function reasonSchema(date?: { current: string | null }, difference = false, outstanding = false) {
  const fields = z.object({
    reason: z.string(),
    newApplyTo: z.string(),
    difference: z.string(),
    outstanding: z.string(),
  });
  return fields.superRefine((v, ctx) => {
    if (v.reason.trim().length < 3)
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'validation.too_short' });
    if (difference && v.difference.trim().length < 3)
      ctx.addIssue({ code: 'custom', path: ['difference'], message: 'validation.too_short' });
    if (outstanding && v.outstanding.trim().length < 3)
      ctx.addIssue({ code: 'custom', path: ['outstanding'], message: 'validation.too_short' });
    if (date && !(v.newApplyTo && (!date.current || v.newApplyTo > date.current)))
      ctx.addIssue({
        code: 'custom',
        path: ['newApplyTo'],
        message: v.newApplyTo ? 'project.deadline_not_later' : 'validation.required',
      });
  });
}
type ReasonFields = z.infer<ReturnType<typeof reasonSchema>>;

/** What a lifecycle move sends beside its own action. */
export interface ReasonInput {
  reason: string;
  newApplyTo?: string;
  stockDifferenceReason?: string;
  returnOutstandingReason?: string;
}

/**
 * Asks for the reason of a lifecycle move (and, for the deadline extension, the new end date)
 * before it is sent; the caller sends it and hands back its pending state and refusal.
 */
export function ReasonDialog({
  title,
  confirm,
  danger = false,
  date,
  difference = false,
  outstanding = false,
  pending,
  error,
  errorDetails,
  notice,
  initialReason = '',
  onConfirm,
  onClose,
}: {
  title: string;
  confirm: string;
  danger?: boolean;
  /** The current end date, when the move asks for a later one. */
  date?: { current: string | null };
  /** The close found the stock account unbalanced: the reason for the difference is asked too. */
  difference?: boolean;
  /** The close found returned money still out: the reason it is closed anyway is asked too. */
  outstanding?: boolean;
  pending: boolean;
  error: unknown;
  /** What the error names beyond its message (the projects of a merge conflict). */
  errorDetails?: ReactNode;
  /** What the move should know before it is sent (a budget passed, at the close). */
  notice?: ReactNode;
  /** The reason the field starts with (the one written when the close started). */
  initialReason?: string;
  onConfirm: (input: ReasonInput) => void;
  onClose: () => void;
}) {
  const t = useTranslations('admin.projects.lifecycle');
  const tc = useTranslations('common.action');
  const current = date?.current;
  const asksDate = Boolean(date);
  const schema = useMemo(
    () =>
      reasonSchema(asksDate ? { current: current ?? null } : undefined, difference, outstanding),
    [asksDate, current, difference, outstanding],
  );
  const form = useForm<ReasonFields>({
    resolver: useSchemaResolver(schema),
    defaultValues: { reason: initialReason, newApplyTo: '', difference: '', outstanding: '' },
    reValidateMode: 'onSubmit',
  });
  const ready = schema.safeParse(useWatch({ control: form.control })).success;
  const failure = error instanceof ApiFailure ? error : undefined;

  // Enter in the date field submits too; a move already on its way is not sent twice
  const send = ({ reason, newApplyTo, difference: why, outstanding: whyOut }: ReasonFields) => {
    if (pending) return;
    onConfirm({
      reason: reason.trim(),
      ...(newApplyTo ? { newApplyTo } : {}),
      ...(difference ? { stockDifferenceReason: why.trim() } : {}),
      ...(outstanding ? { returnOutstandingReason: whyOut.trim() } : {}),
    });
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
          // never "cancel" beside an action that may itself cancel (a draft, a merge)
          cancelLabel={tc('go_back')}
          onCancel={onClose}
          submitLabel={confirm}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={!ready}
          submitVariant={danger ? 'danger' : 'primary'}
        />
      }
    >
      <Form form={form} onSubmit={send} label={title} error={failure?.message}>
        {failure && errorDetails}
        {notice}
        {date && (
          <FormDateField
            name="newApplyTo"
            label={t('new_apply_to')}
            hint={date.current ? t('after', { date: formatDate(date.current) }) : undefined}
            required
            min={date.current ?? undefined}
          />
        )}
        <FormTextField
          name="reason"
          rows={4}
          label={t('reason')}
          hint={t('reason_hint')}
          required
          maxLength={1000}
        />
        {difference && (
          <FormTextField
            name="difference"
            rows={3}
            label={t('difference_reason')}
            hint={t('difference_hint')}
            required
            maxLength={1000}
          />
        )}
        {outstanding && (
          <FormTextField
            name="outstanding"
            rows={3}
            label={t('outstanding_reason')}
            hint={t('outstanding_hint')}
            required
            maxLength={1000}
          />
        )}
      </Form>
    </Dialog>
  );
}
