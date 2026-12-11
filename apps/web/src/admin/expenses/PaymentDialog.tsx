import { uuidv7 } from '@css/shared';
import { CASH, claimPaymentSchema } from '@css/shared/expenses';
import { isoDateInDhaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Dialog, Form, FormDateField, FormSelectField, FormTextField } from '@/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { useReferenceList } from '../../features/expenses/expenses-api';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import {
  type OfficeClaimDetail,
  PAYMENT_METHOD_LIST,
  payClaim,
  type Payment,
} from './office-claims-api';

const FIELDS = z.object({
  amount: z.string(),
  paidOn: z.string(),
  methodCode: z.string(),
  transactionId: z.string(),
});
type PaymentFields = z.infer<typeof FIELDS>;

/**
 * The request from what was typed: the transaction id only when one is written, and never for
 * cash, so an id typed under another method before cash was chosen is not sent with it.
 */
const bodyOf = (v: PaymentFields) => ({
  amount: v.amount,
  paidOn: v.paidOn,
  methodCode: v.methodCode,
  ...(v.methodCode !== CASH && v.transactionId.trim()
    ? { transactionId: v.transactionId.trim() }
    : {}),
});

/** The payment's own rules: a method chosen, and a transaction id for every method but cash. */
const SCHEMA = FIELDS.superRefine((v, ctx) => {
  if (!v.methodCode)
    ctx.addIssue({ code: 'custom', path: ['methodCode'], message: 'validation.required' });
})
  .transform(bodyOf)
  .pipe(claimPaymentSchema);

/**
 * Records the payment of a verified claim: its amount is the verified total and cannot be
 * changed; the day, the method from the admin's list and the transaction id (not asked for cash)
 * are filled in. One key is kept while the dialog is open, so a second press or a retry after a
 * lost answer records the payment once.
 */
export function PaymentDialog({
  claim,
  onClose,
  onDone,
}: {
  claim: OfficeClaimDetail;
  onClose: () => void;
  onDone: (payment: Payment) => void;
}) {
  const t = useTranslations('admin.money.claim.payment');
  const ta = useTranslations('admin.money.claim.action');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const [key] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const methods = useReferenceList(PAYMENT_METHOD_LIST);
  const form = useForm<PaymentFields>({
    resolver: useSchemaResolver(SCHEMA),
    defaultValues: {
      amount: claim.verifiedTotal ?? '',
      paidOn: today,
      methodCode: '',
      transactionId: '',
    },
    reValidateMode: 'onSubmit',
  });
  const method = useWatch({ control: form.control, name: 'methodCode' });
  const pending = form.formState.isSubmitting;

  const send = async (values: PaymentFields) => {
    let paid: Payment;
    try {
      paid = await payClaim(claim.id, key, claimPaymentSchema.parse(bodyOf(values)));
    } catch (failure) {
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(paid);
  };

  const options = (methods.data ?? [])
    .filter((m) => m.active)
    .map((m) => ({ value: m.code, label: locale === 'en' ? m.label.en : m.label.bn }));

  return (
    <Dialog
      title={t('title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={ta('pay')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('title')}
        error={form.formState.errors.root?.server?.message}
      >
        <FormTextField name="amount" label={t('amount')} hint={t('amount_hint')} readOnly />
        <FormDateField name="paidOn" label={t('paid_on')} required max={today} />
        <FormSelectField
          name="methodCode"
          label={t('method')}
          placeholder={t('choose')}
          required
          options={options}
        />
        {method !== CASH && (
          <FormTextField
            name="transactionId"
            label={t('transaction')}
            hint={t('transaction_hint')}
            required={method !== ''}
            maxLength={64}
          />
        )}
      </Form>
    </Dialog>
  );
}
