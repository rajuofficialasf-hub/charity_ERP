import { formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { ISSUE_LIST_LIMIT } from '@css/shared/issues';
import { DataTable, type DataTableExtendedColumn, Stack, Text } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import {
  type Issue,
  issueList,
  ISSUES_KEY,
  type IssueView,
} from '../../../features/issues/issues-api';
import { IssueStatus } from '../../../features/issues/IssueStatus';
import { ReportSnippet } from '../../../features/problem-reports/ReportParts';

/** The issues of one view, a page at a time, each opening in full. */
export function IssueTable({
  projectId,
  view,
  onPage,
  onOpen,
}: {
  projectId: string;
  view: IssueView;
  onPage: (page: number) => void;
  onOpen: (issueId: string) => void;
}) {
  const t = useTranslations('issues.office');
  const locale = useLocale() as Locale;
  const list = useQuery({
    queryKey: [...ISSUES_KEY, projectId, 'list', view],
    queryFn: () => issueList(projectId, view),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.meta.total ?? 0;
  // a page past the last one (its only issue was just solved, or an old address): the address
  // moves to the last page that holds issues
  const lastPage = Math.max(1, Math.ceil(total / ISSUE_LIST_LIMIT));
  const beyond = list.isSuccess && !list.isPlaceholderData && view.page > lastPage;
  useEffect(() => {
    if (beyond) onPage(lastPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address is written once per answer
  }, [beyond, lastPage]);
  const raisedAt = (r: Issue) => formatDateTime(new Date(r.createdAt), locale);
  const about = (r: Issue) =>
    r.application
      ? [r.application.beneficiaryName, r.application.appNo ?? t('no_number')]
          .filter(Boolean)
          .join(' · ')
      : t('no_application');
  const holder = (r: Issue) => r.assignedTo?.name ?? t('no_holder');
  const columns: DataTableExtendedColumn<Issue>[] = [
    {
      id: 'problem',
      header: t('column.problem'),
      cell: (r) => (
        <Stack gap={0}>
          <Text>{localized(r.type.label, locale)}</Text>
          <ReportSnippet>{r.description}</ReportSnippet>
        </Stack>
      ),
      isRowHeader: true,
    },
    { id: 'application', header: t('column.application'), cell: about },
    { id: 'status', header: t('column.status'), cell: (r) => <IssueStatus status={r.status} /> },
    { id: 'holder', header: t('column.holder'), cell: holder },
    { id: 'raised', header: t('column.raised'), cell: raisedAt, priority: 2 },
  ];
  return (
    <DataTable
      label={t('list')}
      columns={columns}
      rows={list.data?.data ?? []}
      getRowId={(r) => r.id}
      rowLabel={(r) => `${localized(r.type.label, locale)} · ${about(r)} · ${raisedAt(r)}`}
      onRowOpen={(r) => onOpen(r.id)}
      cardRenderer={(r) => (
        <Stack gap={1}>
          <Stack direction="row" wrap gap={1} align="center">
            <IssueStatus status={r.status} />
            <Text tone="muted">{raisedAt(r)}</Text>
          </Stack>
          <Text>{localized(r.type.label, locale)}</Text>
          <ReportSnippet>{r.description}</ReportSnippet>
          <Text tone="muted">{about(r)}</Text>
          <Text>
            {t('column.holder')}: {holder(r)}
          </Text>
        </Stack>
      )}
      loading={list.isPending}
      error={
        list.error ? (
          <LoadError error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
      emptyTitle={t(`empty.${view.status}`)}
      pagination={{
        page: view.page,
        pageSize: ISSUE_LIST_LIMIT,
        total,
        onPageChange: onPage,
        showPageNumbers: true,
      }}
    />
  );
}
