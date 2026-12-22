import { uuidv7 } from '@css/shared';
import { CASH, claimPaymentSchema } from '@css/shared/expenses';
import { isoDateInDhaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { isAmount, toPaisa } from '@css/shared/projects';
import { Alert, Dialog, Form, FormDateField, FormSelectField, FormTextField } from '@/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { ClaimPayment } from '@css/shared/expenses';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { amountOnly } from '../../features/expenses/amounts';
import { useReferenceList } from '../../features/expenses/expenses-api';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import { PAYMENT_METHOD_LIST, type Payment } from './office-claims-api';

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

/** The most a typed amount may be, and what is said when it is more. */
export interface AmountLimit {
  max: string;
  message: string;
}

/**
 * Records a payment: by default one whose amount is fixed (a verified claim's total, or a family's
 * support at the project's cost), which cannot be changed; or, `editable`, one whose amount is
 * typed (an advance, money that came back), refused above its `limit` or warned about by
 * `warning` while it still records. The day, the method from the admin's list and the
 * transaction id (not asked for cash) are filled in. One key is kept while the dialog is open, so
 * a second press or a retry after a lost answer records the payment once.
 */
export function PaymentDialog({
  amount,
  amountHint,
  editable = false,
  limit,
  warning,
  title,
  submitLabel,
  pay,
  onClose,
  onDone,
}: {
  amount: string;
  /** Why the amount is what it is, or what may be typed. */
  amountHint: string;
  /** Whether the amount is typed, starting from `amount`. */
  editable?: boolean;
  /** The most a typed amount may be. */
  limit?: AmountLimit;
  /** A warning about the typed amount that does not stop it; null when there is none. */
  warning?: (amount: string) => string | null;
  /** The dialog's title and its button; the payment's own by default. */
  title?: string;
  submitLabel?: string;
  /** Sends the payment under the dialog's key. */
  pay: (key: string, body: ClaimPayment) => Promise<Payment>;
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
      amount,
      paidOn: today,
      methodCode: '',
      transactionId: '',
    },
    reValidateMode: 'onSubmit',
  });
  const method = useWatch({ control: form.control, name: 'methodCode' });
  const typed = useWatch({ control: form.control, name: 'amount' });
  const warned = editable && warning && isAmount(typed) ? warning(typed) : null;
  const pending = form.formState.isSubmitting;
  const heading = title ?? t('title');

  const send = async (values: PaymentFields) => {
    if (limit && isAmount(values.amount) && toPaisa(values.amount) > toPaisa(limit.max)) {
      form.setError('amount', { message: limit.message });
      return;
    }
    let paid: Payment;
    try {
      paid = await pay(key, claimPaymentSchema.parse(bodyOf(values)));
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
      title={heading}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={submitLabel ?? ta('pay')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={heading}
        error={form.formState.errors.root?.server?.message}
      >
        <FormTextField
          name="amount"
          label={t('amount')}
          hint={amountHint}
          {...(editable
            ? {
                required: true,
                inputMode: 'decimal' as const,
                maxLength: 15,
                normalize: amountOnly,
              }
            : { readOnly: true })}
        />
        {warned ? <Alert tone="warning">{warned}</Alert> : null}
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
