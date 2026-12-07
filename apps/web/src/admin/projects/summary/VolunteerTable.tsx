import { formatCount, formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { DataTable, type DataTableExtendedColumn } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import type { AreaFilterValues } from '../../AreaFilter';
import { EmptyValue } from '../../EmptyValue';
import {
  DASHBOARD_PAGE_SIZE,
  DASHBOARD_STALE_MS,
  type DashboardFigures,
  type DashboardVolunteer,
  dashboardKey,
  dashboardVolunteers,
} from './dashboard-api';

/**
 * The volunteers at work on a session inside the reader's reach: how many are active and how many
 * teams they lead, and each volunteer with the applications brought, the people approved and
 * served, and the day of their last work. No rating and no category is shown here. The rows come
 * a page at a time; another area starts at the first page (the page mounts this table anew for
 * each area).
 */
export function VolunteerTable({
  projectId,
  area,
  counts,
  distributes,
}: {
  projectId: string;
  area: AreaFilterValues;
  counts: DashboardFigures['volunteers'];
  /** The session distributes, so the people served are counted. */
  distributes: boolean;
}) {
  const t = useTranslations('admin.projects.summary.team');
  const tp = useTranslations('admin.projects');
  const locale = useLocale() as Locale;
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...dashboardKey(projectId), 'volunteers', area, page],
    queryFn: () => dashboardVolunteers(projectId, area, page),
    placeholderData: keepPreviousData,
    staleTime: DASHBOARD_STALE_MS,
  });
  const number = (n: number) => formatCount(n, locale);
  const lastWork = (v: DashboardVolunteer) =>
    v.lastWorkAt ? formatDate(v.lastWorkAt) : <EmptyValue label={tp('detail.none')} />;
  const columns: DataTableExtendedColumn<DashboardVolunteer>[] = [
    { id: 'name', header: t('name'), cell: (v) => v.name, isRowHeader: true },
    { id: 'region', header: t('region'), cell: (v) => localized(v.region.name, locale) },
    {
      id: 'applications',
      header: t('applications'),
      cell: (v) => number(v.applications),
      numeric: true,
    },
    { id: 'approved', header: t('approved'), cell: (v) => number(v.approved), numeric: true },
    ...(distributes
      ? [
          {
            id: 'distributed',
            header: t('distributed'),
            cell: (v: DashboardVolunteer) => number(v.distributed),
            numeric: true,
          },
        ]
      : []),
    { id: 'last_work', header: t('last_work'), cell: lastWork },
  ];
  return (
    <DataTable
      title={t('title')}
      description={t('counts', { active: number(counts.active), teams: number(counts.teams) })}
      label={t('title')}
      columns={columns}
      rows={list.data?.data ?? []}
      getRowId={(v) => v.volunteerId}
      rowLabel={(v) => v.name}
      loading={list.isPending}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={t('empty')}
      pagination={{
        page,
        pageSize: DASHBOARD_PAGE_SIZE,
        total: list.data?.meta.total ?? 0,
        onPageChange: setPage,
        showPageNumbers: true,
      }}
      cardRenderer={(v) => (
        <div className="admin-permission-card">
          <strong>{v.name}</strong>
          <span>{localized(v.region.name, locale)}</span>
          <span>
            {t('applications')} {number(v.applications)} · {t('approved')} {number(v.approved)}
            {distributes ? ` · ${t('distributed')} ${number(v.distributed)}` : ''}
          </span>
          <span>
            {t('last_work')}: {lastWork(v)}
          </span>
        </div>
      )}
    />
  );
}
