import { toEnglishDigits } from '@css/shared';
import {
  type ClaimDecision,
  claimDecisionSchema,
  type ClaimDecisionBody,
  verifiedTotal,
} from '@css/shared/expenses';
import { formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { fromPaisa, isAmount, toPaisa } from '@css/shared/projects';
import { Dialog, Form, FormSection, FormTextField, Text } from '@/ui';
import { useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../api/client';
import { useCategoryName } from '../../features/expenses/expenses-api';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { DialogActions } from '../DialogActions';
import './claim-review.css';
import { decideClaim, type OfficeClaimDetail } from './office-claims-api';

type Item = OfficeClaimDetail['items'][number];

/** An amount as typed: digits and one point, English digits only. */
const amountOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9.]/g, '');

const FIELDS = z.object({
  reason: z.string(),
  items: z.array(z.object({ itemId: z.string(), amount: z.string(), reason: z.string() })),
});
type DecisionFields = z.infer<typeof FIELDS>;

/** An amount as allowed: the typed figure, a lowered one with its reason. */
const verifiedItems = (items: readonly Item[], typed: DecisionFields['items']) =>
  typed.map((v) => {
    const amount = toEnglishDigits(v.amount.trim());
    const claimed = items.find((item) => item.id === v.itemId);
    const lowered =
      isAmount(amount) && claimed !== undefined && toPaisa(amount) < toPaisa(claimed.amount);
    return {
      itemId: v.itemId,
      verifiedAmount: amount,
      ...(lowered && v.reason.trim() ? { reason: v.reason.trim() } : {}),
    };
  });

/**
 * The form's rules are the server's: a verification has an allowed amount for each item, none
 * above what was claimed, a lowered one with its reason, and allows something; a send-back or a
 * rejection has its reason.
 */
function decisionSchema(decision: ClaimDecision, items: readonly Item[]) {
  return FIELDS.superRefine((v, ctx) => {
    if (decision !== 'verify') {
      if (!v.reason.trim())
        ctx.addIssue({ code: 'custom', path: ['reason'], message: 'workflow.reason_required' });
      return;
    }
    const { total, problems } = verifiedTotal(items, verifiedItems(items, v.items));
    for (const problem of problems) {
      const index = v.items.findIndex((i) => i.itemId === problem.itemId);
      if (index < 0) continue;
      const field = problem.code === 'validation.lowered_needs_reason' ? 'reason' : 'amount';
      ctx.addIssue({ code: 'custom', path: ['items', index, field], message: problem.code });
    }
    if (!problems.length && total === 0n)
      ctx.addIssue({
        code: 'custom',
        path: ['items', 0, 'amount'],
        message: 'validation.verified_zero',
      });
  })
    .transform((v): ClaimDecisionBody =>
      decision === 'verify'
        ? { decision, items: verifiedItems(items, v.items) }
        : { decision, reason: v.reason.trim() },
    )
    .pipe(claimDecisionSchema);
}

/** The total of the amounts allowed so far, the unfinished ones left out. */
function allowedTotal(typed: readonly { amount: string }[]): string {
  let paisa = 0n;
  for (const item of typed) {
    const amount = toEnglishDigits(item.amount.trim());
    if (isAmount(amount)) paisa += toPaisa(amount);
  }
  return fromPaisa(paisa);
}

/**
 * The office's decision on a sent claim: a verification with the amount allowed for each item,
 * each one first the claimed amount (a lowered one asks its reason, which the volunteer reads), or
 * a send-back for correction or a rejection with its reason. The claim's version goes with it, so
 * a decision taken meanwhile by someone else is refused rather than overwritten.
 */
export function DecisionDialog({
  claim,
  decision,
  onClose,
  onDone,
}: {
  claim: OfficeClaimDetail;
  decision: ClaimDecision;
  onClose: () => void;
  onDone: (decision: ClaimDecision) => void;
}) {
  const t = useTranslations('admin.money.claim');
  const tc = useTranslations('common.action');
  const ts = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const name = useCategoryName();
  const schema = useMemo(() => decisionSchema(decision, claim.items), [decision, claim.items]);
  const form = useForm<DecisionFields>({
    resolver: useSchemaResolver(schema),
    defaultValues: {
      reason: '',
      items: claim.items.map((i) => ({ itemId: i.id, amount: i.amount, reason: '' })),
    },
    reValidateMode: 'onSubmit',
  });
  const typed = useWatch({ control: form.control, name: 'items' });
  const pending = form.formState.isSubmitting;
  const title = t(`decision.${decision}_title`);
  const taka = (amount: string) => formatTaka(Number(amount), locale);

  const send = async (values: DecisionFields) => {
    try {
      await decideClaim(claim, schema.parse(values));
    } catch (failure) {
      // a decision taken meanwhile: the page reads the claim again
      if (failure instanceof ApiFailure && failure.status === 412) {
        form.setError('root.server', { message: t('stale') });
        return;
      }
      showFailure(form, failure, ts('text'));
      return;
    }
    onDone(decision);
  };

  return (
    <Dialog
      title={title}
      size="medium"
      open
      onClose={onClose}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={t(`action.${decision}`)}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          submitVariant={decision === 'reject' ? 'danger' : 'primary'}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={title}
        error={form.formState.errors.root?.server?.message}
      >
        {decision === 'verify' ? (
          <>
            <Text tone="muted">{t('decision.verify_note')}</Text>
            {claim.items.map((item, index) => (
              <FormSection
                key={item.id}
                title={t('decision.item', {
                  category: name(item.categoryCode),
                  amount: taka(item.amount),
                })}
              >
                <FormTextField
                  name={`items.${index}.amount`}
                  label={t('decision.allowed')}
                  required
                  inputMode="decimal"
                  maxLength={15}
                  normalize={amountOnly}
                />
                <FormTextField
                  name={`items.${index}.reason`}
                  label={t('decision.lowered_reason')}
                  maxLength={500}
                />
              </FormSection>
            ))}
            <div className="claim-review-total" aria-live="polite">
              <span>{t('decision.allowed_total')}</span>
              <strong>{taka(allowedTotal(typed))}</strong>
            </div>
          </>
        ) : (
          <FormTextField
            name="reason"
            rows={4}
            label={t('decision.reason')}
            hint={t('decision.reason_help')}
            required
            maxLength={500}
          />
        )}
      </Form>
    </Dialog>
  );
}
