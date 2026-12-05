import { formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Chip, DataTable, type DataTableExtendedColumn, Stack } from '@/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { ledgerKey, type LedgerRow, projectLedger } from './accounts-api';
import { taka } from './BudgetCard';

/**
 * The project's ledger rows, newest first: when, the bucket, the amount, what wrote it and who.
 * The ledger is never changed; a row that cancels an earlier one carries the negated amount and
 * says so.
 */
export function LedgerRows({ projectId }: { projectId: string }) {
  const t = useTranslations('admin.money');
  const locale = useLocale() as Locale;
  const list = useInfiniteQuery({
    queryKey: ledgerKey(projectId),
    queryFn: ({ pageParam }) => projectLedger(projectId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.meta.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  const reference = (r: LedgerRow) => (
    <Stack direction="row" gap={1} align="center" wrap>
      <span>{t(`reference.${r.referenceType}`)}</span>
      {r.reversesId && <Chip tone="neutral">{t('account.ledger.reversal')}</Chip>}
    </Stack>
  );
  const columns: DataTableExtendedColumn<LedgerRow>[] = [
    {
      id: 'when',
      header: t('account.ledger.when'),
      cell: (r) => formatDateTime(r.createdAt, locale),
      priority: 2,
    },
    {
      id: 'bucket',
      header: t('account.ledger.bucket'),
      cell: (r) => t(`bucket.${r.bucket}`),
      isRowHeader: true,
    },
    {
      id: 'amount',
      header: t('account.ledger.amount'),
      cell: (r) => taka(r.amount, locale),
      numeric: true,
    },
    { id: 'reference', header: t('account.ledger.reference'), cell: reference },
    {
      id: 'by',
      header: t('account.ledger.by'),
      cell: (r) => r.createdByName ?? t('account.ledger.system'),
      priority: 3,
    },
  ];

  return (
    <>
      <DataTable
        title={t('account.ledger.title')}
        label={t('account.ledger.title')}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        rowLabel={(r) => t(`bucket.${r.bucket}`)}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t('account.ledger.empty')}
        cardRenderer={(r) => (
          <div className="admin-permission-card">
            <strong>{t(`bucket.${r.bucket}`)}</strong>
            <span>
              {taka(r.amount, locale)} · {formatDateTime(r.createdAt, locale)}
            </span>
            {reference(r)}
          </div>
        )}
        dense
      />
      {list.hasNextPage && (
        <Button
          variant="text"
          size="small"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('account.more')}
        </Button>
      )}
    </>
  );
}
