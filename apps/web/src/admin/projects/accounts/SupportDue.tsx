import { formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, DataTable, type DataTableExtendedColumn } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { taka } from '../../../features/expenses/amounts';
import { PaymentDialog } from '../../expenses/PaymentDialog';
import { PROJECTS_KEY } from '../projects-api';
import { paySupport, type SupportDue as Due, supportDue, supportDueKey } from './accounts-api';
import { useCursorList } from '../../use-cursor-list';

/**
 * The families of a self-reliance session whose beneficiary passed the final exam and whose
 * support waits, oldest first. Each is paid from here at the project's cost per beneficiary,
 * which the dialog shows and does not let anyone change; the server checks the exam again.
 */
export function SupportDue({ projectId }: { projectId: string }) {
  const t = useTranslations('admin.money.account.support');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [paying, setPaying] = useState<Due | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { list, rows } = useCursorList(supportDueKey(projectId), (cursor) =>
    supportDue(projectId, cursor),
  );
  const name = (d: Due) => d.beneficiaryName ?? d.appNo ?? '—';

  const columns: DataTableExtendedColumn<Due>[] = [
    { id: 'beneficiary', header: t('beneficiary'), cell: name, isRowHeader: true },
    { id: 'app_no', header: t('app_no'), cell: (d) => d.appNo ?? '—', priority: 2 },
    { id: 'passed_on', header: t('passed_on'), cell: (d) => formatDate(d.passedOn) },
    {
      id: 'amount',
      header: t('amount'),
      cell: (d) => (d.amount === null ? '—' : taka(d.amount, locale)),
      numeric: true,
    },
  ];
  const noCost = rows.some((d) => d.amount === null);

  return (
    <>
      {notice && (
        <Alert tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {noCost && <Alert tone="warning">{t('no_cost')}</Alert>}
      <DataTable
        title={t('title')}
        description={t('hint')}
        label={t('title')}
        columns={columns}
        rows={rows}
        getRowId={(d) => d.applicationId}
        rowLabel={name}
        rowActions={(d) =>
          d.amount === null ? null : (
            <Button variant="secondary" size="small" onClick={() => setPaying(d)}>
              {t('pay')}
            </Button>
          )
        }
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t('empty')}
        cardRenderer={(d) => (
          <div className="admin-permission-card">
            <strong>{name(d)}</strong>
            <span>
              {d.amount === null ? '—' : taka(d.amount, locale)} · {formatDate(d.passedOn)}
            </span>
          </div>
        )}
      />
      {list.hasNextPage && (
        <Button
          variant="text"
          size="small"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('more')}
        </Button>
      )}
      {paying && paying.amount !== null && (
        <PaymentDialog
          amount={paying.amount}
          amountHint={t('amount_hint')}
          pay={(key, body) => paySupport(projectId, paying.applicationId, key, body)}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            setNotice(t('done'));
            // the family leaves the list, and the account and the ledger take the payment
            void queryClient.invalidateQueries({
              queryKey: [...PROJECTS_KEY, 'accounts', projectId],
            });
          }}
        />
      )}
    </>
  );
}
