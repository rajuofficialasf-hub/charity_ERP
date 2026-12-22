import { toEnglishDigits, uuidv7 } from '@css/shared';
import { type CourierAddress, receiptSchemaFor } from '@css/shared/distribution';
import { formatCount, formatDate, isoDateInDhaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  Alert,
  Card,
  Chip,
  DescriptionList,
  EmptyState,
  FieldHeader,
  Form,
  FormDateField,
  FormSubmitButton,
  FormTextField,
  Skeleton,
  Text,
} from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { failedOnTheWay } from '../../lib/or-cached';
import {
  type Dispatch,
  dispatchesKey,
  ownDispatches,
  receiveDispatch,
  stockKey,
} from './distribution-api';
import { useMyProject } from '../projects/my-projects-api';
import { RemainingCard } from './RemainingCard';
import { loadDistributionStore, useStockUnit } from './use-today';
import './distribution.css';

/** A dispatch as the page shows it: the server's, or the phone's copy of the last sync. */
interface ShownDispatch {
  id: string;
  quantity: number;
  dispatchedOn: string;
  courierAddress: CourierAddress | null;
  note: string | null;
  receipt: { receivedQuantity: number; receivedOn: string; plannedOn: string } | null;
}

/**
 * The volunteer's packages on a distribution project: each dispatch the office sent, confirmed
 * once with the number that arrived and the day the distribution is planned, and the packages
 * left at the end. Without network the page shows the dispatches the phone held at the last
 * sync, and a confirmation waits for the network.
 */
export function ReceivePage() {
  const t = useTranslations('distribution.receive');
  const unit = useStockUnit();
  return (
    <AccountPage title={() => t('title', { unit })} ownHeader>
      {() => (
        <>
          <DocumentTitle title={t('title', { unit })} />
          <ReceiveView />
        </>
      )}
    </AccountPage>
  );
}

function ReceiveView() {
  const { projectId = '' } = useParams();
  const t = useTranslations('distribution.receive');
  const unit = useStockUnit();
  const tm = useTranslations('projects.mine');
  const locale = useLocale() as Locale;
  const [notice, setNotice] = useState<string>();
  // a closed project keeps its packages to read; nothing is written while the project is being read,
  // and a read that failed or waits for the network leaves the writes to the server, which refuses
  // them on a project not running
  const project = useMyProject(projectId);
  const closed = project.data?.status === 'closed';
  const writable = !closed && !(project.isPending && project.fetchStatus === 'fetching');
  const list = useQuery({
    queryKey: dispatchesKey(projectId),
    queryFn: async (): Promise<{ dispatches: ShownDispatch[]; fromPhone: boolean }> => {
      try {
        return { dispatches: await ownDispatches(projectId), fromPhone: false };
      } catch (error) {
        if (!failedOnTheWay(error)) throw error;
        const store = await loadDistributionStore();
        const set = await store.cachedDistributionOf(projectId).catch(() => null);
        if (!set) throw error;
        return { dispatches: set.dispatches, fromPhone: true };
      }
    },
  });
  const back = { label: tm('back'), to: `/my-projects/${projectId}` };
  if (list.isPending || list.error)
    return (
      <>
        <FieldHeader title={t('title', { unit })} back={back} />
        {list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Skeleton shape="card" />
        )}
      </>
    );
  const { dispatches, fromPhone } = list.data;
  const received = dispatches.filter((d) => d.receipt).length;
  return (
    <div className="distribution-page">
      <FieldHeader
        title={t('title', { unit })}
        back={back}
        progress={
          dispatches.length > 0
            ? {
                label: t('progress', {
                  unit,
                  done: formatCount(received, locale),
                  total: formatCount(dispatches.length, locale),
                }),
                value: received,
                max: dispatches.length,
              }
            : undefined
        }
      />
      {closed && <Alert tone="info">{tm('closed_note')}</Alert>}
      {fromPhone && <Alert tone="info">{t('offline')}</Alert>}
      {notice && (
        <Alert tone="success" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Alert>
      )}
      {dispatches.length === 0 ? (
        <EmptyState icon="folder" title={t('empty', { unit })} />
      ) : (
        dispatches.map((d) => (
          <DispatchCard
            key={d.id}
            projectId={projectId}
            dispatch={d}
            canConfirm={!fromPhone && writable}
            onConfirmed={() => setNotice(t('confirmed'))}
          />
        ))
      )}
      {!fromPhone && <RemainingCard projectId={projectId} writable={writable} />}
    </div>
  );
}

function DispatchCard({
  projectId,
  dispatch: d,
  canConfirm,
  onConfirmed,
}: {
  projectId: string;
  dispatch: ShownDispatch;
  canConfirm: boolean;
  onConfirmed: () => void;
}) {
  const t = useTranslations('distribution.receive');
  const unit = useStockUnit();
  const locale = useLocale() as Locale;
  const facts = [
    {
      label: t('courier'),
      value: d.courierAddress ? `${d.courierAddress.name}, ${d.courierAddress.address}` : null,
    },
    ...(d.note ? [{ label: t('note'), value: d.note }] : []),
  ];
  return (
    <Card
      title={d.receipt ? t('done') : t('arrived', { unit })}
      icon="package"
      action={d.receipt ? <Chip tone="success">{t('done')}</Chip> : undefined}
    >
      <div className="distribution-stack">
        <Text>
          {t('sent', {
            unit,
            count: formatCount(d.quantity, locale),
            date: formatDate(d.dispatchedOn),
          })}
        </Text>
        <DescriptionList items={facts} />
        {d.receipt ? (
          <Text tone="muted">
            {t('done_text', {
              count: formatCount(d.receipt.receivedQuantity, locale),
              date: formatDate(d.receipt.receivedOn),
              planned: formatDate(d.receipt.plannedOn),
            })}
          </Text>
        ) : canConfirm ? (
          <ReceiptForm projectId={projectId} dispatch={d} onConfirmed={onConfirmed} />
        ) : null}
      </div>
    </Card>
  );
}

/** The receipt as typed: the number as text, the reason empty when none is written. */
const FIELDS = z.object({
  receivedQuantity: z.string(),
  receivedOn: z.string(),
  plannedOn: z.string(),
  shortfallReason: z.string(),
});
type ReceiptFields = z.infer<typeof FIELDS>;

/** The receipt's body from what was typed. */
const receiptOf = (v: ReceiptFields) => ({
  receivedQuantity: v.receivedQuantity === '' ? Number.NaN : Number(v.receivedQuantity),
  receivedOn: v.receivedOn,
  plannedOn: v.plannedOn,
  ...(v.shortfallReason.trim() ? { shortfallReason: v.shortfallReason.trim() } : {}),
});

const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

function ReceiptForm({
  projectId,
  dispatch: d,
  onConfirmed,
}: {
  projectId: string;
  dispatch: ShownDispatch;
  onConfirmed: () => void;
}) {
  const t = useTranslations('distribution.receive');
  const unit = useStockUnit();
  const ts = useTranslations('common.state.error');
  const queryClient = useQueryClient();
  // one key for this receipt, so a second press while the first is on its way answers the first
  const [key] = useState(() => uuidv7());
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const schema = useMemo(
    () =>
      FIELDS.transform(receiptOf).pipe(
        receiptSchemaFor(d.quantity, { dispatchedOn: d.dispatchedOn, today }),
      ),
    [d.quantity, d.dispatchedOn, today],
  );
  const form = useForm<ReceiptFields>({
    resolver: useSchemaResolver(schema),
    defaultValues: {
      receivedQuantity: String(d.quantity),
      receivedOn: today,
      plannedOn: today,
      shortfallReason: '',
    },
    reValidateMode: 'onSubmit',
  });
  const typed = useWatch({ control: form.control, name: 'receivedQuantity' });
  const short = typed !== '' && Number(typed) < d.quantity;

  const confirm = async (values: ReceiptFields) => {
    let done: Dispatch;
    try {
      done = await receiveDispatch(d.id, key, receiptOf(values));
    } catch (failure) {
      showFailure(form, failure, ts('text'));
      return;
    }
    queryClient.setQueryData<{ dispatches: ShownDispatch[]; fromPhone: boolean }>(
      dispatchesKey(projectId),
      (old) =>
        old && { ...old, dispatches: old.dispatches.map((x) => (x.id === done.id ? done : x)) },
    );
    await queryClient.invalidateQueries({ queryKey: stockKey(projectId) });
    onConfirmed();
  };

  return (
    <Form
      form={form}
      onSubmit={confirm}
      label={t('confirm')}
      error={form.formState.errors.root?.server?.message}
    >
      <FormTextField
        name="receivedQuantity"
        label={t('received_quantity', { unit })}
        required
        inputMode="numeric"
        maxLength={6}
        normalize={digitsOnly}
      />
      <FormDateField
        name="receivedOn"
        label={t('received_on')}
        required
        min={d.dispatchedOn}
        max={today}
      />
      <FormDateField name="plannedOn" label={t('planned_on')} required />
      {short && (
        <FormTextField
          name="shortfallReason"
          label={t('shortfall_reason')}
          hint={t('shortfall_hint')}
          required
          maxLength={500}
        />
      )}
      <FormSubmitButton variant="field" fullWidth>
        {t('confirm')}
      </FormSubmitButton>
    </Form>
  );
}
