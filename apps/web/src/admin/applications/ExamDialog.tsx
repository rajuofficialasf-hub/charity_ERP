import { uuidv7 } from '@css/shared';
import { isoDateInDhaka } from '@css/shared/format';
import {
  Dialog,
  Form,
  FormDateField,
  FormSelectField,
  FormTextField,
  RadioGroup,
  Text,
} from '@/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { recordExamResult } from './applications-api';

/** The beneficiary in the list of who sat the exam. */
const SELF = 'self';

const FIELDS = z
  .object({
    type: z.enum(['initial', 'final']),
    whom: z.string().min(1, 'validation.required'),
    heldOn: z.string().min(1, 'validation.required'),
    result: z.enum(['passed', 'failed'], { message: 'validation.required' }),
    score: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    if (!v.score) return;
    // at most two decimals, read from the text: 0.29 * 100 is not a whole number in floating point
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(v.score) || Number(v.score) > 100)
      ctx.addIssue({ code: 'custom', path: ['score'], message: 'validation.out_of_range' });
  });
type ExamFields = z.input<typeof FIELDS>;

/**
 * One person's result of the initial or final exam: which exam, who sat it (the beneficiary or a
 * family member), the day, pass or fail as the দায়ী judges, and the marks if any. One client id
 * is kept while the dialog is open, so a second press or a retry after a lost answer records the
 * result once.
 */
export function ExamDialog({
  applicationId,
  beneficiaryName,
  members,
  hasInitial,
  onClose,
  onDone,
}: {
  applicationId: string;
  beneficiaryName: string;
  members: readonly { id: string; name: string | null }[];
  /** Whether the beneficiary has sat the initial exam, which makes the final the next one. */
  hasInitial: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('applications.office.exams');
  const tc = useTranslations('common');
  const [clientUuid] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const form = useForm<ExamFields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: {
      type: hasInitial ? 'final' : 'initial',
      whom: SELF,
      heldOn: today,
      result: undefined,
      score: '',
    },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;

  const send = async (v: ExamFields) => {
    const score = v.score.trim();
    try {
      await recordExamResult(applicationId, {
        clientUuid,
        type: v.type,
        heldOn: v.heldOn,
        passed: v.result === 'passed',
        ...(score ? { score: Number(score) } : {}),
        ...(v.whom === SELF ? {} : { familyMemberId: v.whom }),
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
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('action.cancel')}
          onCancel={onClose}
          submitLabel={t('dialog.send')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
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
          name="type"
          render={({ field }) => (
            <RadioGroup
              label={t('dialog.type')}
              orientation="horizontal"
              options={(['initial', 'final'] as const).map((value) => ({
                value,
                label: t(`type.${value}`),
              }))}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <FormSelectField
          name="whom"
          label={t('dialog.whom')}
          required
          options={[
            { value: SELF, label: t('beneficiary', { name: beneficiaryName }) },
            // a reader who does not read the household chooses the members by their place
            ...members.map((m, i) => ({
              value: m.id,
              label: m.name ?? t('member_n', { n: i + 1 }),
            })),
          ]}
        />
        <FormDateField
          name="heldOn"
          label={t('dialog.held_on')}
          hint={t('dialog.held_on_hint')}
          required
          max={today}
        />
        <Controller
          control={form.control}
          name="result"
          render={({ field, fieldState }) => (
            <RadioGroup
              label={t('dialog.result')}
              orientation="horizontal"
              required
              options={(['passed', 'failed'] as const).map((value) => ({
                value,
                label: t(value),
              }))}
              value={field.value ?? null}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
        <FormTextField
          name="score"
          type="number"
          label={t('dialog.score')}
          hint={t('dialog.score_hint')}
        />
        <Text tone="muted">{t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}
