import { formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { fromPaisa, toPaisa } from '@css/shared/projects';
import { Alert, Button, Card, Chip, ConfirmDialog, Stack, Text } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import type { ApplicationAdvances } from '../../api/schemas';
import { taka } from '../../features/expenses/amounts';
import { useReferenceName } from '../../features/expenses/expenses-api';
import { PaymentDialog } from '../expenses/PaymentDialog';
import { PAYMENT_METHOD_LIST } from '../expenses/office-claims-api';
import { cancelReturn, recordAdvancePayment } from './advances-api';
import type { OfficeApplication } from './applications-api';

/** What was done, for the page's notice. */
export type AdvanceStep = 'advance' | 'return' | 'cancel';
type ReturnRecord = ApplicationAdvances['returns']['items'][number];

/**
 * The money of work paid ahead (a tube well) on its review page: each advance sent with the total
 * against the planned cost, and the money its settlement left to come back with each record of
 * what came, a cancelled one kept with who cancelled it and why. A holder of the payment record
 * sends an advance, warned when the advances would pass the planned cost, and records money that
 * came back, never more than is still out; a holder of the cancel cancels a wrong record.
 */
export function AdvancePanel({
  application: a,
  onChanged,
}: {
  application: OfficeApplication;
  onChanged: (step: AdvanceStep) => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.advances');
  const locale = useLocale() as Locale;
  const method = useReferenceName(PAYMENT_METHOD_LIST);
  const [dialog, setDialog] = useState<'advance' | 'return' | null>(null);
  const [cancelling, setCancelling] = useState<ReturnRecord | null>(null);
  const [failure, setFailure] = useState<string>();
  const ts = useTranslations('common.state.error');
  const advances = a.advances;
  const money = (amount: string) => taka(amount, locale);
  const cancel = useMutation({
    mutationFn: ({ record, reason }: { record: ReturnRecord; reason: string }) =>
      cancelReturn(record.id, reason),
    onSuccess: async () => {
      setCancelling(null);
      await onChanged('cancel');
    },
    // the dialog closes; the card says why the record stays
    onError: (error) => {
      setCancelling(null);
      setFailure(error instanceof ApiFailure ? error.message : ts('text'));
    },
  });
  if (!advances) return null;
  const r = advances.returns;
  const owed = toPaisa(r.returned) > 0n || r.items.length > 0;

  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        advances.mayRecord ? (
          <Button variant="secondary" size="small" onClick={() => setDialog('advance')}>
            {t('record')}
          </Button>
        ) : null
      }
    >
      <Stack gap={3}>
        {failure ? (
          <Alert tone="error" onDismiss={() => setFailure(undefined)}>
            {failure}
          </Alert>
        ) : null}
        {advances.items.length ? (
          <ul className="money-records" aria-label={t('list')}>
            {advances.items.map((p) => (
              <li key={p.id} className="money-record">
                <Text>{formatDate(p.paidOn)}</Text>
                <strong>{money(p.amount)}</strong>
                <Text tone="muted">{method(p.methodCode)}</Text>
                {p.transactionId ? (
                  <Text tone="muted">{t('transaction', { id: p.transactionId })}</Text>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Text tone="muted">{t('empty')}</Text>
        )}
        <Stack direction="row" gap={3} wrap>
          <Text>{t('total', { amount: money(advances.total) })}</Text>
          {advances.plannedCost ? (
            <Text tone="muted">{t('planned', { amount: money(advances.plannedCost) })}</Text>
          ) : null}
        </Stack>
        {owed ? (
          <section aria-labelledby={`returns-${a.id}`}>
            <Stack gap={2}>
              <Stack direction="row" gap={2} align="center" justify="between" wrap>
                <strong id={`returns-${a.id}`}>{t('returns.title')}</strong>
                {r.mayRecord ? (
                  <Button variant="secondary" size="small" onClick={() => setDialog('return')}>
                    {t('returns.record')}
                  </Button>
                ) : null}
              </Stack>
              <ul className="money-figures" aria-label={t('returns.figures')}>
                {(['returned', 'received', 'outstanding'] as const).map((key) => (
                  <li key={key}>
                    <Text tone="muted">{t(`returns.${key}`)}</Text>
                    <strong>{money(figureOf(r, key))}</strong>
                  </li>
                ))}
              </ul>
              {r.items.length ? (
                <ul className="money-records" aria-label={t('returns.list')}>
                  {r.items.map((p) => (
                    <li key={p.id} className="money-record">
                      <Text>{formatDate(p.paidOn)}</Text>
                      <strong>{money(p.amount)}</strong>
                      <Text tone="muted">{method(p.methodCode)}</Text>
                      {p.transactionId ? (
                        <Text tone="muted">{t('transaction', { id: p.transactionId })}</Text>
                      ) : null}
                      {p.recordedByName ? (
                        <Text tone="muted">
                          {t('returns.recorded_by', { name: p.recordedByName })}
                        </Text>
                      ) : null}
                      {p.cancelled ? (
                        <>
                          <Chip tone="neutral">{t('returns.cancelled')}</Chip>
                          <Text tone="muted">
                            {p.cancelled.byName && p.cancelled.reason
                              ? t('returns.cancelled_by', {
                                  name: p.cancelled.byName,
                                  date: formatDate(p.cancelled.at),
                                  reason: p.cancelled.reason,
                                })
                              : t('returns.cancelled_on', { date: formatDate(p.cancelled.at) })}
                          </Text>
                        </>
                      ) : r.mayCancel ? (
                        <Button
                          variant="text"
                          size="small"
                          aria-label={t('returns.cancel_label', { amount: money(p.amount) })}
                          onClick={() => setCancelling(p)}
                        >
                          {t('returns.cancel')}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Stack>
          </section>
        ) : null}
      </Stack>
      {dialog === 'advance' ? (
        <PaymentDialog
          amount=""
          editable
          title={t('dialog_title')}
          submitLabel={t('dialog_title')}
          amountHint={t('amount_hint')}
          warning={(typed) => {
            if (!advances.plannedCost) return null;
            const total = toPaisa(advances.total) + toPaisa(typed);
            return total > toPaisa(advances.plannedCost)
              ? t('over_planned', {
                  planned: money(advances.plannedCost),
                  total: money(fromPaisa(total)),
                })
              : null;
          }}
          pay={(key, body) => recordAdvancePayment(a.projectId, a.id, 'advance', key, body)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void onChanged('advance');
          }}
        />
      ) : null}
      {dialog === 'return' ? (
        <PaymentDialog
          amount=""
          editable
          title={t('returns.dialog_title')}
          submitLabel={t('returns.record')}
          amountHint={t('returns.amount_hint', { amount: money(r.outstanding) })}
          limit={{
            max: r.outstanding,
            message: t('returns.above', { amount: money(r.outstanding) }),
          }}
          pay={(key, body) => recordAdvancePayment(a.projectId, a.id, 'advance_return', key, body)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void onChanged('return');
          }}
        />
      ) : null}
      {cancelling ? (
        <ConfirmDialog
          open
          title={t('returns.cancel_title', { amount: money(cancelling.amount) })}
          message={t('returns.cancel_message')}
          confirmLabel={t('returns.cancel')}
          tone="danger"
          reasonRequired
          reasonLabel={t('returns.cancel_reason')}
          pending={cancel.isPending}
          onConfirm={(reason) => {
            setFailure(undefined);
            cancel.mutate({ record: cancelling, reason });
          }}
          onCancel={() => setCancelling(null)}
        />
      ) : null}
    </Card>
  );
}

/** One of the three figures of the money to come back. */
const figureOf = (
  r: ApplicationAdvances['returns'],
  key: 'returned' | 'received' | 'outstanding',
) => (key === 'returned' ? r.returned : key === 'received' ? r.received : r.outstanding);
