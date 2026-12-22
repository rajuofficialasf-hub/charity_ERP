import { toEnglishDigits } from '@css/shared';
import { remainderSchema } from '@css/shared/distribution';
import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  Alert,
  Card,
  Chip,
  DescriptionList,
  Form,
  FormSubmitButton,
  FormTextField,
  Skeleton,
  Text,
} from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { failedOnTheWay } from '../../lib/or-cached';
import { ownStock, reportRemaining, stockKey, type VolunteerStock } from './distribution-api';
import { useStockUnit } from './use-today';

/** The figure as typed: the number as text, the note empty when none is written. */
const FIELDS = z.object({ quantity: z.string(), note: z.string() });
type RemainingFields = z.infer<typeof FIELDS>;

const remainderOf = (v: RemainingFields) => ({
  quantity: v.quantity === '' ? Number.NaN : Number(v.quantity),
  ...(v.note.trim() ? { note: v.note.trim() } : {}),
});
const SCHEMA = FIELDS.transform(remainderOf).pipe(remainderSchema);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

/**
 * The volunteer's stock account on the project and the packages left at the end: the figure and
 * what was done with them, changed until the office checks it, which settles it.
 */
export function RemainingCard({
  projectId,
  writable = true,
}: {
  projectId: string;
  /** False on a project that no longer runs: the figures show, nothing is written. */
  writable?: boolean;
}) {
  const t = useTranslations('distribution.remaining');
  const unit = useStockUnit();
  const tc = useTranslations('distribution.stock');
  const locale = useLocale() as Locale;
  const stock = useQuery({ queryKey: stockKey(projectId), queryFn: () => ownStock(projectId) });
  if (stock.isPending) return <Skeleton shape="card" />;
  if (stock.error)
    return failedOnTheWay(stock.error) ? (
      <Alert tone="info">{t('offline')}</Alert>
    ) : (
      <LoadError error={stock.error} onRetry={() => void stock.refetch()} />
    );
  const { data: account, meta } = stock.data;
  const remainder = account.remainder;
  const count = (n: number) => formatCount(n, locale);
  return (
    <Card
      title={t('title', { unit })}
      icon="package"
      action={
        remainder ? (
          <Chip tone={remainder.verifiedAt ? 'success' : 'warning'}>
            {remainder.verifiedAt ? t('checked') : t('waiting')}
          </Chip>
        ) : undefined
      }
    >
      <div className="distribution-stack">
        <DescriptionList
          layout="grid"
          columns={2}
          items={[
            { label: tc('received'), value: count(account.received) },
            { label: tc('distributed'), value: count(account.distributed) },
            { label: tc('damaged'), value: count(account.damaged) },
            { label: tc('remaining'), value: remainder ? count(remainder.quantity) : null },
          ]}
        />
        {remainder?.verifiedAt ? (
          <Text tone="muted">
            {t('verified', {
              name: remainder.verifiedByName ?? '',
              date: formatDate(remainder.verifiedAt),
            })}
          </Text>
        ) : writable ? (
          <RemainingForm projectId={projectId} account={account} etag={meta.etag} />
        ) : null}
      </div>
    </Card>
  );
}

function RemainingForm({
  projectId,
  account,
  etag,
}: {
  projectId: string;
  account: VolunteerStock;
  etag: string | undefined;
}) {
  const t = useTranslations('distribution.remaining');
  const unit = useStockUnit();
  const ts = useTranslations('common.state.error');
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm<RemainingFields>({
    resolver: useSchemaResolver(SCHEMA),
    defaultValues: {
      quantity: account.remainder ? String(account.remainder.quantity) : '',
      note: account.remainder?.note ?? '',
    },
    reValidateMode: 'onSubmit',
  });
  const send = async (values: RemainingFields) => {
    setSaved(false);
    try {
      const next = await reportRemaining(projectId, remainderOf(values), etag);
      queryClient.setQueryData(stockKey(projectId), next);
      setSaved(true);
    } catch (failure) {
      // the account moved since it was read: read it again before the figure goes
      if (failure instanceof ApiFailure && failure.status === 412) {
        form.setError('root.server', { message: t('changed') });
        await queryClient.invalidateQueries({ queryKey: stockKey(projectId) });
        return;
      }
      showFailure(form, failure, ts('text'));
    }
  };
  return (
    <>
      <Text tone="muted">{t('text', { unit })}</Text>
      {saved && (
        <Alert tone="success" onDismiss={() => setSaved(false)}>
          {t('saved')}
        </Alert>
      )}
      <Form
        form={form}
        onSubmit={send}
        label={t('title', { unit })}
        error={form.formState.errors.root?.server?.message}
      >
        <FormTextField
          name="quantity"
          label={t('quantity', { unit })}
          required
          inputMode="numeric"
          maxLength={6}
          normalize={digitsOnly}
        />
        <FormTextField name="note" label={t('note')} hint={t('note_hint')} maxLength={500} />
        <FormSubmitButton>{t('submit')}</FormSubmitButton>
      </Form>
    </>
  );
}
