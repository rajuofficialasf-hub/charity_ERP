import { toEnglishDigits, uuidv7 } from '@css/shared';
import {
  DONOR_PURPOSES,
  type DonorCreate,
  donorCounts,
  donorCreateSchema,
  donorSharesSchema,
  sessionPricesOf,
} from '@css/shared/qurbani';
import { Alert, Button, Dialog, Form, FormSelectField, FormTextField, Text } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../../api/client';
import { LoadError } from '../../../components/LoadError';
import { showFailure, useSchemaResolver } from '../../../lib/form-schema';
import { amountOnly } from '../../../features/expenses/amounts';
import { DialogActions } from '../../DialogActions';
import { components, setupKey } from '../setup/setup-api';
import { changeDonorShares, createDonor, type Donor } from './qurbani-api';

/** A count as typed: empty is none. */
const countOf = (typed: string) => (typed.trim() === '' ? 0 : Number(typed.trim()));
const text = (typed: string) => (typed.trim() ? typed.trim() : undefined);
// a count typed in Bengali digits is kept, written in English digits
const digits = (typed: string) => toEnglishDigits(typed).replace(/[^0-9]/g, '');

const DONOR_FIELDS = z.object({
  name: z.string(),
  mobile: z.string(),
  email: z.string(),
  amount: z.string(),
  purpose: z.string(),
  transactionId: z.string(),
  cowShares: z.string(),
  goats: z.string(),
  comment: z.string(),
});
type DonorFields = z.infer<typeof DONOR_FIELDS>;
/** The request from what was typed: an empty optional field is not sent. */
const donorBody = (v: DonorFields): DonorCreate => {
  const purpose = DONOR_PURPOSES.find((p) => p === v.purpose);
  const mobile = text(v.mobile);
  const email = text(v.email);
  const transactionId = text(v.transactionId);
  const comment = text(v.comment);
  return {
    name: v.name.trim(),
    amount: v.amount.trim(),
    cowShares: countOf(v.cowShares),
    goats: countOf(v.goats),
    ...(mobile ? { mobile } : {}),
    ...(email ? { email } : {}),
    ...(purpose ? { purpose } : {}),
    ...(transactionId ? { transactionId } : {}),
    ...(comment ? { comment } : {}),
  };
};
const DONOR_SCHEMA = DONOR_FIELDS.transform(donorBody).pipe(donorCreateSchema);

/**
 * A donor entered by hand on the system's own form (a cash donor): the name, the contact, the
 * amount and the counts, and the person who writes it stands as the approver. One key is kept
 * while the dialog is open, so a second press saves the donor once.
 */
export function DonorDialog({
  projectId,
  onClose,
  onDone,
}: {
  projectId: string;
  onClose: () => void;
  onDone: (donor: Donor) => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const td = useTranslations('admin.projects.qurbani.donor_dialog');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  const [key] = useState(() => uuidv7());
  const form = useForm<DonorFields>({
    resolver: useSchemaResolver(DONOR_SCHEMA),
    defaultValues: {
      name: '',
      mobile: '',
      email: '',
      amount: '',
      purpose: '',
      transactionId: '',
      cowShares: '',
      goats: '',
      comment: '',
    },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;
  // the session's prices, to propose the counts from the amount
  const parts = useQuery({
    queryKey: setupKey(projectId, 'components'),
    queryFn: () => components(projectId),
  });
  const prices = sessionPricesOf(
    parts.data?.find((c) => c.componentKey === 'donors_animals')?.settings,
  );
  const [amount, purpose] = useWatch({ control: form.control, name: ['amount', 'purpose'] });
  const [proposal, setProposal] = useState<{
    note: 'made' | 'mismatch' | 'none';
    amount: string;
    purpose: string;
  } | null>(null);
  // a note about one amount is not left beside another
  const note =
    proposal && proposal.amount === amount && proposal.purpose === purpose ? proposal.note : null;
  // the counts the last proposal wrote, so a second one replaces them and never the official's own
  const proposed = useRef(new Map<'cowShares' | 'goats', string>());
  // the counts the amount buys at the session's prices; a count the official typed is never changed
  const propose = () => {
    const counts = donorCounts(
      {
        amount: amount.trim() || null,
        purpose: DONOR_PURPOSES.find((p) => p === purpose) ?? null,
        cowShares: null,
        goats: null,
      },
      prices,
    );
    if (counts.needsCount) return setProposal({ note: 'none', amount, purpose });
    const fill = (name: 'cowShares' | 'goats', count: number) => {
      const now = form.getValues(name).trim();
      if (now && now !== proposed.current.get(name)) return;
      const next = count > 0 ? String(count) : '';
      form.setValue(name, next);
      proposed.current.set(name, next);
    };
    fill('cowShares', counts.cowShares);
    fill('goats', counts.goats);
    setProposal({ note: counts.mismatch ? 'mismatch' : 'made', amount, purpose });
  };
  const send = async (values: DonorFields) => {
    let made: Donor;
    try {
      made = await createDonor(projectId, key, donorCreateSchema.parse(donorBody(values)));
    } catch (failure) {
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(made);
  };

  return (
    <Dialog
      title={td('title')}
      size="medium"
      open
      fullScreenOnPhone
      onClose={onClose}
      dismissible={!pending}
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={td('save')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={td('title')}
        error={form.formState.errors.root?.server?.message}
      >
        <Alert tone="info">{td('approver_note')}</Alert>
        <FormTextField name="name" label={t('field.name')} required maxLength={500} />
        <div className="donor-fields">
          <FormTextField name="mobile" label={t('field.mobile')} inputMode="tel" maxLength={40} />
          <FormTextField name="email" label={t('field.email')} inputMode="email" maxLength={254} />
          <FormTextField
            name="amount"
            label={t('field.amount')}
            inputMode="decimal"
            normalize={amountOnly}
            required
            maxLength={20}
          />
          <FormSelectField
            name="purpose"
            label={t('field.purpose')}
            options={DONOR_PURPOSES.map((p) => ({ value: p, label: td(`purpose.${p}`) }))}
          />
          <FormTextField
            name="cowShares"
            label={t('field.cowShares')}
            inputMode="numeric"
            normalize={digits}
            maxLength={3}
          />
          <FormTextField
            name="goats"
            label={t('field.goats')}
            inputMode="numeric"
            normalize={digits}
            maxLength={3}
          />
        </div>
        <div>
          <Button
            variant="secondary"
            size="small"
            disabled={!amount.trim() || !parts.isSuccess}
            onClick={propose}
          >
            {td('propose')}
          </Button>
        </div>
        {parts.isError && (
          <LoadError
            error={parts.error}
            onRetry={() => void parts.refetch()}
            message={td('prices_failed')}
          />
        )}
        {/* read out when it changes */}
        <div role="status">
          {note ? (
            <Text tone="muted" size="small">
              {td(
                note === 'made'
                  ? 'proposed'
                  : note === 'mismatch'
                    ? 'propose_mismatch'
                    : 'propose_none',
              )}
            </Text>
          ) : null}
        </div>
        <FormTextField name="transactionId" label={t('field.transactionId')} maxLength={200} />
        <FormTextField name="comment" label={t('field.comment')} rows={3} maxLength={1000} />
      </Form>
    </Dialog>
  );
}

const SHARES_FIELDS = z.object({ cowShares: z.string(), goats: z.string() });
type SharesFields = z.infer<typeof SHARES_FIELDS>;
const sharesBody = (v: SharesFields) => ({
  cowShares: countOf(v.cowShares),
  goats: countOf(v.goats),
});
const SHARES_SCHEMA = SHARES_FIELDS.transform(sharesBody).pipe(donorSharesSchema);

/**
 * A donor's counts changed before their shares are placed, under the version the list read: a
 * donor somebody changed meanwhile is refused and the list is read again.
 */
export function SharesDialog({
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
  const t = useTranslations('admin.projects.qurbani');
  const td = useTranslations('admin.projects.qurbani.shares_dialog');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  const title = td('title', { name: donor.name });
  const form = useForm<SharesFields>({
    resolver: useSchemaResolver(SHARES_SCHEMA),
    defaultValues: { cowShares: String(donor.cowShares), goats: String(donor.goats) },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;
  const send = async (values: SharesFields) => {
    let changed: Donor;
    try {
      changed = await changeDonorShares(donor, donorSharesSchema.parse(sharesBody(values)));
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.status === 412) {
        form.setError('root.server', { message: td('stale') });
        onStale();
        return;
      }
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(changed);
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
          submitLabel={td('save')}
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
        <div className="donor-fields">
          <FormTextField
            name="cowShares"
            label={t('field.cowShares')}
            inputMode="numeric"
            normalize={digits}
            maxLength={3}
          />
          <FormTextField
            name="goats"
            label={t('field.goats')}
            inputMode="numeric"
            normalize={digits}
            maxLength={3}
          />
        </div>
      </Form>
    </Dialog>
  );
}
