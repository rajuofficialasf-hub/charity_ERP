import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Card,
  DataTable,
  type DataTableExtendedColumn,
  DescriptionList,
  Stack,
} from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { taka } from '../../../features/expenses/amounts';
import { useAuth } from '../../../lib/auth';
import { recordAdvancePayment } from '../../applications/advances-api';
import { PaymentDialog } from '../../expenses/PaymentDialog';
import { canWorkClaims } from '../../roles';
import { useCursorList } from '../../use-cursor-list';
import { PROJECTS_KEY } from '../projects-api';
import {
  type PaidAheadRow,
  paidAheadKey,
  paidAheadRows,
  type ProjectAccount,
} from './accounts-api';

/**
 * The money of a session whose work is paid ahead (a tube well): what the advances, the vouchers
 * and the settlements came to across the session, what of the returned money came back and what is
 * still out, then the same per tube well inside the reader's reach. Whoever records payments notes
 * money that came back from here, never more than is still out on that tube well; the server
 * checks the amount again.
 */
export function PaidAhead({
  projectId,
  totals,
}: {
  projectId: string;
  totals: NonNullable<ProjectAccount['paidAhead']>;
}) {
  const t = useTranslations('admin.money.account.paid_ahead');
  const tr = useTranslations('applications.office.advances.returns');
  const locale = useLocale() as Locale;
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const [returning, setReturning] = useState<PaidAheadRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { list, rows } = useCursorList(paidAheadKey(projectId), (cursor) =>
    paidAheadRows(projectId, cursor),
  );
  const money = (amount: string) => taka(amount, locale);
  const records = Boolean(me && canWorkClaims(me));
  const name = (r: PaidAheadRow) => r.appNo ?? '—';

  const columns: DataTableExtendedColumn<PaidAheadRow>[] = [
    {
      id: 'app_no',
      header: t('app_no'),
      cell: (r) => (
        <Link to={`/admin/applications/${r.applicationId}`} className="admin-person-name">
          {name(r)}
        </Link>
      ),
      isRowHeader: true,
    },
    { id: 'advances', header: t('advances'), cell: (r) => money(r.advances), numeric: true },
    {
      id: 'verified',
      header: t('verified'),
      cell: (r) => money(r.vouchersVerified),
      numeric: true,
      priority: 2,
    },
    {
      id: 'actual',
      header: t('actual_expense'),
      cell: (r) => money(r.actualExpense),
      numeric: true,
      priority: 2,
    },
    {
      id: 'received',
      header: t('received'),
      cell: (r) => money(r.received),
      numeric: true,
      priority: 3,
    },
    {
      id: 'outstanding',
      header: t('outstanding'),
      cell: (r) => money(r.outstanding),
      numeric: true,
    },
  ];

  return (
    <section aria-label={t('title')}>
      <Card title={t('title')} icon="money" headingLevel={3}>
        <Stack gap={2}>
          {notice && (
            <Alert tone="success" onDismiss={() => setNotice(null)}>
              {notice}
            </Alert>
          )}
          <DescriptionList
            layout="grid"
            columns={4}
            items={[
              { label: t('advances'), value: money(totals.advances) },
              { label: t('submitted'), value: money(totals.vouchersSubmitted) },
              { label: t('verified'), value: money(totals.vouchersVerified) },
              { label: t('actual_expense'), value: money(totals.actualExpense) },
              { label: t('returned'), value: money(totals.returned) },
              { label: t('received'), value: money(totals.received) },
              { label: t('outstanding'), value: money(totals.outstanding) },
            ]}
          />
          {totals.applicationsOutstanding > 0 && (
            <Alert tone="warning">
              {t('applications_outstanding', {
                count: formatCount(totals.applicationsOutstanding, locale),
              })}
            </Alert>
          )}
          <DataTable
            label={t('table')}
            columns={columns}
            rows={rows}
            getRowId={(r) => r.applicationId}
            rowLabel={name}
            rowActions={(r) =>
              records && Number(r.outstanding) > 0 ? (
                <Button variant="secondary" size="small" onClick={() => setReturning(r)}>
                  {tr('record')}
                </Button>
              ) : null
            }
            loading={list.isPending}
            error={
              list.error ? (
                <LoadError error={list.error} onRetry={() => void list.refetch()} />
              ) : undefined
            }
            emptyTitle={t('empty')}
            cardRenderer={(r) => (
              <div className="admin-permission-card">
                <strong>{name(r)}</strong>
                <span>
                  {t('advances')}: {money(r.advances)} · {t('outstanding')}: {money(r.outstanding)}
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
        </Stack>
      </Card>
      {returning && (
        <PaymentDialog
          amount=""
          editable
          title={tr('dialog_title')}
          submitLabel={tr('record')}
          amountHint={tr('amount_hint', { amount: money(returning.outstanding) })}
          limit={{
            max: returning.outstanding,
            message: tr('above', { amount: money(returning.outstanding) }),
          }}
          pay={(key, body) =>
            recordAdvancePayment(projectId, returning.applicationId, 'advance_return', key, body)
          }
          onClose={() => setReturning(null)}
          onDone={() => {
            setReturning(null);
            setNotice(tr('done'));
            // the row, the totals and the ledger take the money that came back
            void queryClient.invalidateQueries({
              queryKey: [...PROJECTS_KEY, 'accounts', projectId],
            });
          }}
        />
      )}
    </section>
  );
}
