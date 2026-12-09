import { formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { PROBLEM_REPORT_STATUSES, type ProblemReportStatus } from '@css/shared/problem-reports';
import { Alert, DataTable, type DataTableExtendedColumn, Page, Stack, Tabs, Text } from '@/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import {
  type ProblemReport,
  PROBLEM_REPORT_PAGE_SIZE,
  PROBLEM_REPORTS_KEY,
  reportList,
} from '../../features/problem-reports/problem-reports-api';
import { ReportSnippet } from '../../features/problem-reports/ReportParts';
import { ReportStatus } from '../../features/problem-reports/ReportStatus';
import { useAuth } from '../../lib/auth';
import { ForbiddenContent } from '../AdminLayout';
import { canSeeProblemReports } from '../roles';
import { ReportDetail } from './ReportDetail';
import { type ReportMove, StatusDialog } from './StatusDialog';

const statusOf = (text: string | null): ProblemReportStatus =>
  PROBLEM_REPORT_STATUSES.find((s) => s === text) ?? 'new';

/**
 * The problem reports sent from the app (docs/ui/SCREENS.md): new, in progress and resolved in
 * three tabs, a page at a time, with the view kept in the address. A report opens in full beside
 * the list, where its reader takes it up or resolves it with a comment for the reporter. The
 * server decides the rows and the moves.
 */
export function ProblemReportsPage() {
  const { me } = useAuth();
  const t = useTranslations('problem-reports.admin');
  const ts = useTranslations('problem-reports.status');
  const [params, setParams] = useSearchParams();
  if (!me) return null;
  if (!canSeeProblemReports(me)) return <ForbiddenContent />;
  const status = statusOf(params.get('status'));
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  /** Writes the view to the address; a change of tab starts at the first page. */
  const show = (next: ProblemReportStatus, toPage = 1) =>
    setParams(
      {
        ...(next === 'new' ? {} : { status: next }),
        ...(toPage > 1 ? { page: String(toPage) } : {}),
      },
      { replace: true },
    );
  return (
    <>
      <DocumentTitle title={t('title')} />
      <Page title={t('title')} description={t('description')} documentTitle={false} />
      <Tabs
        label={t('tabs')}
        value={status}
        onChange={(id) => show(statusOf(id))}
        items={PROBLEM_REPORT_STATUSES.map((s) => ({
          value: s,
          label: ts(s),
          content:
            s === status ? (
              <ReportTable status={status} page={page} onPage={(n) => show(status, n)} />
            ) : null,
        }))}
      />
    </>
  );
}

/** The reports of one tab, a page at a time, each opening in full with its moves. */
function ReportTable({
  status,
  page,
  onPage,
}: {
  status: ProblemReportStatus;
  page: number;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('problem-reports.admin');
  const locale = useLocale() as Locale;
  const [openId, setOpenId] = useState<string | null>(null);
  const [move, setMove] = useState<ReportMove | null>(null);
  const [outcome, setOutcome] = useState<'started' | 'resolved' | 'changed' | null>(null);
  const list = useQuery({
    queryKey: [...PROBLEM_REPORTS_KEY, 'all', status, page],
    queryFn: () => reportList(status, page),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.meta.total ?? 0;
  // a page past the last one (its only report was just moved, or an old address): the address
  // moves to the last page that holds reports
  const lastPage = Math.max(1, Math.ceil(total / PROBLEM_REPORT_PAGE_SIZE));
  const beyond = list.isSuccess && !list.isPlaceholderData && page > lastPage;
  useEffect(() => {
    if (beyond) onPage(lastPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address is written once per answer
  }, [beyond, lastPage]);
  const report = list.data?.data.find((r) => r.id === openId) ?? null;
  const sentAt = (r: ProblemReport) => formatDateTime(new Date(r.createdAt), locale);
  const kindOf = (r: ProblemReport) =>
    t(`kind.${r.reporter.kind === 'volunteer' ? 'volunteer' : 'staff'}`);
  const columns: DataTableExtendedColumn<ProblemReport>[] = [
    {
      id: 'reporter',
      header: t('column.reporter'),
      cell: (r) => (
        <Stack gap={0}>
          <Text>{r.reporter.name}</Text>
          <Text tone="muted">{kindOf(r)}</Text>
        </Stack>
      ),
      isRowHeader: true,
    },
    {
      id: 'problem',
      header: t('column.problem'),
      cell: (r) => <ReportSnippet>{r.description}</ReportSnippet>,
    },
    { id: 'status', header: t('column.status'), cell: (r) => <ReportStatus status={r.status} /> },
    { id: 'sent', header: t('column.sent'), cell: sentAt, priority: 2 },
  ];
  return (
    <Stack gap={2}>
      {outcome && (
        <Alert
          tone={outcome === 'changed' ? 'warning' : 'success'}
          onDismiss={() => setOutcome(null)}
        >
          {t(outcome)}
        </Alert>
      )}
      <DataTable
        label={t('list')}
        columns={columns}
        rows={list.data?.data ?? []}
        getRowId={(r) => r.id}
        rowLabel={(r) => `${r.reporter.name} · ${sentAt(r)}`}
        onRowOpen={(r) => {
          setOutcome(null);
          setOpenId(r.id);
        }}
        cardRenderer={(r) => (
          <Stack gap={1}>
            <Stack direction="row" wrap gap={1} align="center">
              <ReportStatus status={r.status} />
              <Text tone="muted">{sentAt(r)}</Text>
            </Stack>
            <Text>
              {r.reporter.name} · {kindOf(r)}
            </Text>
            <ReportSnippet>{r.description}</ReportSnippet>
          </Stack>
        )}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t(`empty.${status}`)}
        pagination={{
          page,
          pageSize: PROBLEM_REPORT_PAGE_SIZE,
          total,
          onPageChange: onPage,
          showPageNumbers: true,
        }}
      />
      {report && !move && (
        <ReportDetail report={report} onMove={setMove} onClose={() => setOpenId(null)} />
      )}
      {report && move && (
        <StatusDialog
          report={report}
          move={move}
          onDone={(moved) => {
            setMove(null);
            setOpenId(null);
            setOutcome(moved ? (move === 'resolved' ? 'resolved' : 'started') : 'changed');
          }}
          onCancel={() => setMove(null)}
        />
      )}
    </Stack>
  );
}
