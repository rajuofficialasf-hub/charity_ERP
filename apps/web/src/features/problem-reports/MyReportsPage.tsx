import { formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { DataTable, type DataTableExtendedColumn, EmptyState, LinkButton, Stack, Text } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import {
  myReports,
  type ProblemReport,
  PROBLEM_REPORT_PAGE_SIZE,
  PROBLEM_REPORTS_KEY,
} from './problem-reports-api';
import { REPORT_PROBLEM_PATH } from './ReportProblemPage';
import { ReportStatus } from './ReportStatus';
import { ReportReply, ReportText } from './ReportParts';

/** My problem reports: what the person reported, where each stands, and the central team's reply. */
export function MyReportsPage() {
  const t = useTranslations('problem-reports.mine');
  return (
    <AccountPage title={() => t('title')} description={t('description')} wide>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <ReportList />
        </>
      )}
    </AccountPage>
  );
}

function ReportList() {
  const t = useTranslations('problem-reports.mine');
  const td = useTranslations('problem-reports.detail');
  const locale = useLocale() as Locale;
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...PROBLEM_REPORTS_KEY, 'mine', page],
    queryFn: () => myReports(page),
    placeholderData: keepPreviousData,
  });
  const newReport = (
    <LinkButton variant="secondary" startIcon="warning" to={REPORT_PROBLEM_PATH}>
      {t('new')}
    </LinkButton>
  );
  if (list.isSuccess && list.data.meta.total === 0)
    return <EmptyState title={t('empty')} description={t('empty_hint')} action={newReport} />;
  const sentAt = (r: ProblemReport) => formatDateTime(new Date(r.createdAt), locale);
  const columns: DataTableExtendedColumn<ProblemReport>[] = [
    {
      id: 'problem',
      header: td('description'),
      cell: (r) => <ReportBody report={r} />,
      isRowHeader: true,
    },
    { id: 'status', header: td('status'), cell: (r) => <ReportStatus status={r.status} /> },
    { id: 'sent', header: td('sent'), cell: sentAt, priority: 2 },
  ];
  return (
    <Stack gap={2}>
      <Stack direction="row" justify="end">
        {newReport}
      </Stack>
      <DataTable
        label={t('list')}
        columns={columns}
        rows={list.data?.data ?? []}
        getRowId={(r) => r.id}
        rowLabel={(r) => r.description}
        cardRenderer={(r) => (
          <Stack gap={1}>
            <Stack direction="row" wrap gap={1} align="center">
              <ReportStatus status={r.status} />
              <Text tone="muted">{t('sent_at', { time: sentAt(r) })}</Text>
            </Stack>
            <ReportBody report={r} />
          </Stack>
        )}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError
              title={t('load_failed')}
              error={list.error}
              onRetry={() => void list.refetch()}
            />
          ) : undefined
        }
        emptyTitle={t('empty')}
        pagination={{
          page,
          pageSize: PROBLEM_REPORT_PAGE_SIZE,
          total: list.data?.meta.total ?? 0,
          onPageChange: setPage,
          showPageNumbers: true,
        }}
      />
    </Stack>
  );
}

/** What the person wrote, and the reply once the report is resolved. */
function ReportBody({ report }: { report: ProblemReport }) {
  const t = useTranslations('problem-reports.mine');
  return (
    <Stack gap={1}>
      <ReportText>{report.description}</ReportText>
      {report.resolution && <ReportReply label={t('reply')} comment={report.resolution.comment} />}
    </Stack>
  );
}
