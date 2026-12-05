import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Chip, DataTable, type DataTableExtendedColumn } from '@/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { type Dispatch, dispatchesKey, projectDispatches } from './distribution-api';

/** The packages sent to the volunteers of the caller's areas, newest first, with each receipt. */
export function DispatchList({ projectId }: { projectId: string }) {
  const t = useTranslations('distribution.office');
  const locale = useLocale() as Locale;
  const list = useInfiniteQuery({
    queryKey: dispatchesKey(projectId),
    queryFn: ({ pageParam }) => projectDispatches(projectId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.meta.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  const receipt = (d: Dispatch) =>
    d.receipt ? (
      <Chip tone="success">
        {t('receipt.done', { count: formatCount(d.receipt.receivedQuantity, locale) })}
      </Chip>
    ) : (
      <Chip tone="warning">{t('receipt.waiting')}</Chip>
    );
  const columns: DataTableExtendedColumn<Dispatch>[] = [
    {
      id: 'volunteer',
      header: t('column.volunteer'),
      cell: (d) => d.volunteerName,
      isRowHeader: true,
    },
    {
      id: 'quantity',
      header: t('column.quantity'),
      cell: (d) => formatCount(d.quantity, locale),
      numeric: true,
    },
    { id: 'on', header: t('column.dispatched_on'), cell: (d) => formatDate(d.dispatchedOn) },
    { id: 'receipt', header: t('column.receipt'), cell: receipt },
  ];

  return (
    <>
      <DataTable
        label={t('dispatches')}
        columns={columns}
        rows={rows}
        getRowId={(d) => d.id}
        rowLabel={(d) => d.volunteerName}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t('dispatches_empty')}
        cardRenderer={(d) => (
          <div className="admin-permission-card">
            <strong>{d.volunteerName}</strong>
            <span>
              {formatCount(d.quantity, locale)} · {formatDate(d.dispatchedOn)}
            </span>
            {receipt(d)}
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
    </>
  );
}
