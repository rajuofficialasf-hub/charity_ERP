import { APPLICATION_KIND_LIST } from '@css/shared/projects';
import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { DataTable, type DataTableExtendedColumn, DateField, Stack } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { useReferenceName } from '../../../features/expenses/expenses-api';
import { EmptyValue } from '../../EmptyValue';
import { DAYS_PAGE, type DistributionDay, daysKey, distributionDays } from './distribution-api';

/**
 * The office's day list: which application was given what on which day and by whom, newest day
 * first, in the caller's areas, narrowed to a span of days. On a session that counts saplings it
 * names each application's kind and the saplings the day gave.
 */
export function DistributionDays({
  projectId,
  saplings,
}: {
  projectId: string;
  /** The session counts saplings (tree planting). */
  saplings: boolean;
}) {
  const t = useTranslations('distribution.office.days');
  const to = useTranslations('distribution.outcome');
  const locale = useLocale() as Locale;
  const kindName = useReferenceName(APPLICATION_KIND_LIST, saplings);
  const [page, setPage] = useState(1);
  const [range, setRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  // a span ending before it starts is not asked; the fields say nothing until it is put right
  const backwards = Boolean(range.from && range.to && range.from > range.to);
  const list = useQuery({
    queryKey: [...daysKey(projectId), page, range],
    queryFn: () => distributionDays(projectId, page, range),
    enabled: !backwards,
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / DAYS_PAGE));
  const first = rows.length ? (page - 1) * DAYS_PAGE + 1 : 0;
  const change = (next: Partial<typeof range>) => {
    setRange((prev) => ({ ...prev, ...next }));
    setPage(1);
  };

  const given = (d: DistributionDay) =>
    typeof d.units === 'number'
      ? t('units', { count: formatCount(d.units, locale) })
      : to(d.outcome);
  const columns: DataTableExtendedColumn<DistributionDay>[] = [
    { id: 'on', header: t('column.on'), cell: (d) => formatDate(d.on) },
    {
      id: 'application',
      header: t('column.application'),
      isRowHeader: true,
      cell: (d) => (
        <span className="admin-person-text">
          <Link to={`/admin/applications/${d.application.id}`} className="admin-person-name">
            {d.application.name ?? d.application.appNo ?? d.application.id}
          </Link>
          {d.application.appNo ? (
            <span className="admin-person-meta">{d.application.appNo}</span>
          ) : null}
        </span>
      ),
    },
    ...(saplings
      ? [
          {
            id: 'kind',
            header: t('column.kind'),
            cell: (d: DistributionDay) =>
              d.application.kindCode ? (
                kindName(d.application.kindCode)
              ) : (
                <EmptyValue label={t('column.kind')} />
              ),
            priority: 2 as const,
          },
        ]
      : []),
    {
      id: 'volunteer',
      header: t('column.volunteer'),
      cell: (d) => d.volunteer?.name ?? <EmptyValue label={t('column.volunteer')} />,
      priority: 2,
    },
    { id: 'given', header: t('column.given'), cell: given, numeric: saplings },
  ];

  return (
    <DataTable
      title={t('title')}
      label={t('title')}
      columns={columns}
      rows={rows}
      getRowId={(d) => d.id}
      loading={list.isPending && !backwards}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={t('empty')}
      toolbar={
        <Stack direction="row" gap={2} wrap>
          <DateField
            label={t('from')}
            value={range.from}
            max={range.to || undefined}
            onChange={(from) => change({ from })}
          />
          <DateField
            label={t('to')}
            value={range.to}
            min={range.from || undefined}
            onChange={(value) => change({ to: value })}
          />
        </Stack>
      }
      cursorPagination={
        list.data
          ? {
              page,
              pageCount,
              onPage: setPage,
              hasPrevious: page > 1,
              hasNext: page < pageCount,
              onPrevious: () => setPage(page - 1),
              onNext: () => setPage(page + 1),
              summary: t('summary', {
                from: formatCount(first, locale),
                to: formatCount(first ? first + rows.length - 1 : 0, locale),
                total: formatCount(total, locale),
              }),
            }
          : undefined
      }
      cardRenderer={(d) => (
        <div className="admin-person-card">
          <div className="admin-person-card-head">
            <span className="admin-person-text">
              <Link to={`/admin/applications/${d.application.id}`} className="admin-person-name">
                {d.application.name ?? d.application.appNo ?? d.application.id}
              </Link>
              <span className="admin-person-meta">
                {[
                  formatDate(d.on),
                  saplings && d.application.kindCode ? kindName(d.application.kindCode) : null,
                  d.volunteer?.name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </div>
          <span>{given(d)}</span>
        </div>
      )}
    />
  );
}
