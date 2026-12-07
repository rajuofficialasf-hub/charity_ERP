import { type Locale, localized } from '@css/shared/i18n';
import { ALERT_KINDS, type AlertKind, type AlertStatus } from '@css/shared/projects';
import {
  DataTable,
  type DataTableExtendedColumn,
  FilterBar,
  Page,
  SelectField,
  Stack,
  Tabs,
} from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useAuth } from '../../lib/auth';
import { ForbiddenContent } from '../AdminLayout';
import { ProjectPicker } from '../projects/ProjectPicker';
import { canSeeAlerts } from '../roles';
import {
  AlertCard,
  AlertCloseButton,
  AlertKind as KindChip,
  AlertWhat,
  AlertWhen,
  AlertWhere,
  useAlertTexts,
} from './AlertRow';
import {
  type Alert,
  ALERT_PAGE_SIZE,
  type AlertFilters,
  alertList,
  ALERTS_KEY,
  ALERTS_STALE_MS,
} from './alerts-api';
import { useAlertClose } from './CloseAlertDialog';

const STATUSES: readonly AlertStatus[] = ['open', 'resolved'];

/** The kind a text names, from the address or the filter; none for any other text. */
const kindOf = (text: string | null): AlertKind | undefined => ALERT_KINDS.find((k) => k === text);

/**
 * The monitoring alerts of every session the reader reaches (docs/ui/SCREENS.md): the open ones
 * and the closed ones in two tabs, narrowed by kind and by session, a page at a time, with the
 * view kept in the address. An alert leads to its session's summary; one about something that
 * happened is closed here with a comment by who may close it. The server decides the rows.
 */
export function AlertsPage() {
  const { me } = useAuth();
  const t = useTranslations('admin.alerts');
  const [params, setParams] = useSearchParams();
  if (!me) return null;
  if (!canSeeAlerts(me)) return <ForbiddenContent />;
  const status: AlertStatus = params.get('status') === 'resolved' ? 'resolved' : 'open';
  const kind = kindOf(params.get('kind'));
  const filters: AlertFilters = {
    status,
    ...(kind ? { kind } : {}),
    ...(params.get('projectId') ? { projectId: params.get('projectId')! } : {}),
  };
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  /** Writes the view to the address; a change of the filters starts at the first page. */
  const show = (next: Partial<AlertFilters>, toPage = 1) => {
    const view = { ...filters, ...next };
    setParams(
      {
        ...(view.status === 'open' ? {} : { status: view.status }),
        ...(view.kind ? { kind: view.kind } : {}),
        ...(view.projectId ? { projectId: view.projectId } : {}),
        ...(toPage > 1 ? { page: String(toPage) } : {}),
      },
      { replace: true },
    );
  };
  return (
    <>
      <DocumentTitle title={t('title')} />
      <Page title={t('title')} description={t('description')} documentTitle={false} />
      <Tabs
        label={t('tabs.label')}
        value={status}
        onChange={(id) => show({ status: id === 'resolved' ? 'resolved' : 'open' })}
        items={STATUSES.map((s) => ({
          value: s,
          label: t(`tabs.${s}`),
          content:
            s === status ? (
              <AlertTable
                filters={filters}
                page={page}
                onFilter={show}
                onPage={(n) => show({}, n)}
              />
            ) : null,
        }))}
      />
    </>
  );
}

/** The alerts of one tab: its filters, its rows a page at a time, and the close of a row. */
function AlertTable({
  filters,
  page,
  onFilter,
  onPage,
}: {
  filters: AlertFilters;
  page: number;
  onFilter: (next: Partial<AlertFilters>) => void;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('admin.alerts');
  const locale = useLocale() as Locale;
  const texts = useAlertTexts();
  const { ask, dialog, notice } = useAlertClose();
  const list = useQuery({
    queryKey: [...ALERTS_KEY, 'all', filters, page],
    queryFn: () => alertList(filters, page),
    placeholderData: keepPreviousData,
    staleTime: ALERTS_STALE_MS,
  });
  const open = filters.status === 'open';
  const total = list.data?.meta.total ?? 0;
  // a page past the last one (its only alert was just closed, or an old address): the address
  // moves to the last page that holds alerts
  const lastPage = Math.max(1, Math.ceil(total / ALERT_PAGE_SIZE));
  const beyond = list.isSuccess && !list.isPlaceholderData && page > lastPage;
  useEffect(() => {
    if (beyond) onPage(lastPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address is written once per answer
  }, [beyond, lastPage]);
  const columns: DataTableExtendedColumn<Alert>[] = [
    {
      id: 'kind',
      header: t('column.kind'),
      cell: (a) => <KindChip alert={a} />,
      isRowHeader: true,
    },
    { id: 'what', header: t('column.what'), cell: (a) => <AlertWhat alert={a} /> },
    { id: 'where', header: t('column.where'), cell: (a) => <AlertWhere alert={a} withProject /> },
    {
      id: 'when',
      header: t(open ? 'column.since' : 'column.closed'),
      cell: (a) => <AlertWhen alert={a} />,
    },
  ];
  return (
    <Stack gap={2}>
      {notice}
      <DataTable
        label={t('list')}
        toolbar={
          <FilterBar
            onClearFilters={
              filters.kind || filters.projectId
                ? () => onFilter({ kind: undefined, projectId: undefined })
                : undefined
            }
          >
            <SelectField
              label={t('filter.kind')}
              value={filters.kind ?? ''}
              onChange={(id) => onFilter({ kind: kindOf(id) })}
              options={[
                { value: '', label: t('filter.any_kind') },
                ...ALERT_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) })),
              ]}
            />
            <ProjectPicker
              value={filters.projectId ?? null}
              onChange={(projectId) => onFilter({ projectId: projectId ?? undefined })}
            />
          </FilterBar>
        }
        columns={columns}
        rows={list.data?.data ?? []}
        getRowId={(a) => a.id}
        rowLabel={(a) => `${texts.kind(a)} · ${localized(a.project.name, locale)}`}
        // the close of a row, where the server lets this reader close it
        rowActions={
          open && list.data?.data.some((a) => a.mayClose)
            ? (a) => <AlertCloseButton alert={a} onClose={ask} />
            : undefined
        }
        cardRenderer={(a) => <AlertCard alert={a} withProject />}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t(`empty.${filters.status}`)}
        pagination={{
          page,
          pageSize: ALERT_PAGE_SIZE,
          total,
          onPageChange: onPage,
          showPageNumbers: true,
        }}
      />
      {dialog}
    </Stack>
  );
}
