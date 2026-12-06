import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { DataTable, type DataTableExtendedColumn } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { EmptyValue } from '../../EmptyValue';
import { LoadError } from '../../../components/LoadError';
import type { AreaFilterValues } from '../../AreaFilter';
import {
  DASHBOARD_PAGE_SIZE,
  DASHBOARD_STALE_MS,
  type DashboardArea,
  dashboardAreas,
  dashboardKey,
} from './dashboard-api';

/**
 * The figures of a session per place: the reader's areas of it, or under a chosen area the places
 * one level below, each with its target where the session set one, its applications, the people
 * approved and served and its volunteers. The rows come a page at a time; another area starts at
 * the first page (the page mounts this table anew for each area).
 */
export function AreaTable({
  projectId,
  area,
  distributes,
}: {
  projectId: string;
  area: AreaFilterValues;
  /** The session distributes, so the people served are counted. */
  distributes: boolean;
}) {
  const t = useTranslations('admin.projects.summary.areas');
  const tp = useTranslations('admin.projects');
  const locale = useLocale() as Locale;
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...dashboardKey(projectId), 'areas', area, page],
    queryFn: () => dashboardAreas(projectId, area, page),
    placeholderData: keepPreviousData,
    staleTime: DASHBOARD_STALE_MS,
  });
  const number = (n: number) => formatCount(n, locale);
  const name = (a: DashboardArea) => localized(a.name, locale);
  const target = (a: DashboardArea) =>
    a.target === null ? <EmptyValue label={tp('detail.none')} /> : number(a.target);
  const columns: DataTableExtendedColumn<DashboardArea>[] = [
    { id: 'place', header: t('place'), cell: name, isRowHeader: true },
    { id: 'target', header: t('target'), cell: target, numeric: true },
    {
      id: 'applications',
      header: t('applications'),
      cell: (a) => number(a.applications),
      numeric: true,
    },
    { id: 'approved', header: t('approved'), cell: (a) => number(a.approved), numeric: true },
    ...(distributes
      ? [
          {
            id: 'distributed',
            header: t('distributed'),
            cell: (a: DashboardArea) => number(a.distributed),
            numeric: true,
          },
        ]
      : []),
    { id: 'volunteers', header: t('volunteers'), cell: (a) => number(a.volunteers), numeric: true },
  ];
  return (
    <DataTable
      title={t('title')}
      label={t('title')}
      columns={columns}
      rows={list.data?.data ?? []}
      getRowId={(a) => a.locationId}
      rowLabel={name}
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
      cardRenderer={(a) => (
        <div className="admin-permission-card">
          <strong>{name(a)}</strong>
          <span>
            {t('target')} {target(a)} · {t('applications')} {number(a.applications)} ·{' '}
            {t('approved')} {number(a.approved)}
          </span>
          <span>
            {distributes ? `${t('distributed')} ${number(a.distributed)} · ` : ''}
            {t('volunteers')} {number(a.volunteers)}
          </span>
        </div>
      )}
    />
  );
}
