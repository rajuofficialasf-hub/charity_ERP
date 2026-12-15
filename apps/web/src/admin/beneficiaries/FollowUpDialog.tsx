import { uuidv7 } from '@css/shared';
import { FOLLOW_UP_METHODS, type FollowUpAnswers } from '@css/shared/beneficiaries';
import { isoDateInDhaka } from '@css/shared/format';
import { isAmount } from '@css/shared/projects';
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
import { type FollowUp, recordFollowUp } from './beneficiaries-api';

/** No project: the follow-up belongs to the person alone. */
const NO_PROJECT = 'none';
const YES_NO = z.enum(['', 'yes', 'no']);

const FIELDS = z
  .object({
    projectId: z.string(),
    method: z.enum(FOLLOW_UP_METHODS),
    evaluatedOn: z.string().min(1, 'validation.required'),
    businessStarted: YES_NO,
    currentIncome: z.string().trim(),
    businessRunning: YES_NO,
    profit: z.string().trim(),
    mainProblem: z.string().trim().max(2000),
    remarks: z.string().trim().max(2000),
  })
  .superRefine((v, ctx) => {
    if (v.currentIncome && !isAmount(v.currentIncome))
      ctx.addIssue({ code: 'custom', path: ['currentIncome'], message: 'validation.out_of_range' });
    // a loss is written with a minus in front
    if (v.profit && !isAmount(v.profit.replace(/^-/, '')))
      ctx.addIssue({ code: 'custom', path: ['profit'], message: 'validation.out_of_range' });
  });
type Fields = z.input<typeof FIELDS>;

const yesNo = (v: Fields['businessStarted']) => (v === '' ? undefined : v === 'yes');

/** The answers given, leaving out the questions left empty. */
function answersOf(v: Fields): FollowUpAnswers {
  const given: FollowUpAnswers = {
    business_started: yesNo(v.businessStarted),
    current_income: v.currentIncome ? Number(v.currentIncome) : undefined,
    business_running: yesNo(v.businessRunning),
    profit: v.profit ? Number(v.profit) : undefined,
    main_problem: v.mainProblem.trim() || undefined,
  };
  return Object.fromEntries(
    Object.entries(given).filter(([, value]) => value !== undefined),
  ) as FollowUpAnswers;
}

/**
 * An official's follow-up of a beneficiary, whenever they check on the person: of one of the
 * person's projects or of none, by a visit or by phone, the day of the check, the answers to the
 * follow-up questions (each may stay empty) and a remark. One client id is kept while the dialog is
 * open, so a second press records the follow-up once.
 */
export function FollowUpDialog({
  beneficiaryId,
  projects,
  onClose,
  onRecorded,
}: {
  beneficiaryId: string;
  /** The person's projects the official sees, with their names in the page's language. */
  projects: readonly { id: string; name: string }[];
  onClose: () => void;
  onRecorded: (made: FollowUp) => void;
}) {
  const t = useTranslations('admin.beneficiaries.profile.follow_up');
  const tc = useTranslations('common');
  const [clientUuid] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const form = useForm<Fields>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: {
      projectId: projects.length === 1 ? projects[0]!.id : NO_PROJECT,
      method: 'phone',
      evaluatedOn: today,
      businessStarted: '',
      currentIncome: '',
      businessRunning: '',
      profit: '',
      mainProblem: '',
      remarks: '',
    },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;

  const send = async (v: Fields) => {
    const answers = answersOf(v);
    const remarks = v.remarks.trim();
    if (Object.keys(answers).length === 0 && !remarks) {
      form.setError('root.server', { message: t('dialog.empty') });
      return;
    }
    let made: FollowUp;
    try {
      made = await recordFollowUp(beneficiaryId, {
        clientUuid,
        ...(v.projectId === NO_PROJECT ? {} : { projectId: v.projectId }),
        method: v.method,
        evaluatedOn: v.evaluatedOn,
        answers,
        ...(remarks ? { remarks } : {}),
      });
    } catch (failure) {
      showFailure(form, failure, tc('state.error.text'));
      return;
    }
    onRecorded(made);
  };

  const yesNoField = (name: 'businessStarted' | 'businessRunning', label: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <RadioGroup
          label={label}
          orientation="horizontal"
          options={[
            { value: 'yes', label: t('yes') },
            { value: 'no', label: t('no') },
          ]}
          value={field.value || null}
          onChange={field.onChange}
        />
      )}
    />
  );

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
        <FormSelectField
          name="projectId"
          label={t('dialog.project')}
          options={[
            ...projects.map((p) => ({ value: p.id, label: p.name })),
            { value: NO_PROJECT, label: t('no_project') },
          ]}
        />
        <Controller
          control={form.control}
          name="method"
          render={({ field }) => (
            <RadioGroup
              label={t('dialog.method')}
              orientation="horizontal"
              options={FOLLOW_UP_METHODS.map((value) => ({
                value,
                label: t(`method.${value}`),
              }))}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <FormDateField name="evaluatedOn" label={t('dialog.date')} required max={today} />
        {yesNoField('businessStarted', t('question.business_started'))}
        <FormTextField
          name="currentIncome"
          inputMode="decimal"
          label={t('question.current_income')}
          hint={t('dialog.income_hint')}
        />
        {yesNoField('businessRunning', t('question.business_running'))}
        <FormTextField
          name="profit"
          inputMode="decimal"
          label={t('question.profit')}
          hint={t('dialog.profit_hint')}
        />
        <FormTextField
          name="mainProblem"
          rows={2}
          maxLength={2000}
          label={t('question.main_problem')}
        />
        <FormTextField
          name="remarks"
          rows={3}
          maxLength={2000}
          label={t('remarks')}
          hint={t('dialog.remarks_hint')}
        />
        <Text tone="muted">{t('dialog.note')}</Text>
      </Form>
    </Dialog>
  );
}
