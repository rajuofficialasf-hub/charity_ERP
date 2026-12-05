import type { ClaimState } from '@css/shared/expenses';
import { formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Chip, type ColorTone, DataTable, type DataTableExtendedColumn } from '@/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { claimsKey, type OfficeClaim, projectClaims } from './accounts-api';
import { taka } from './BudgetCard';

/** The tone of each state of a claim: waiting ones warn, a paid one is done. */
const TONE: Readonly<Record<ClaimState, ColorTone>> = {
  draft: 'neutral',
  submitted: 'warning',
  returned: 'warning',
  verified: 'info',
  paid: 'success',
  rejected: 'error',
};

/** The claims sent by the volunteers of the caller's areas, newest first, with each decision. */
export function ClaimsTable({ projectId }: { projectId: string }) {
  const t = useTranslations('admin.money');
  const locale = useLocale() as Locale;
  const list = useInfiniteQuery({
    queryKey: claimsKey(projectId),
    queryFn: ({ pageParam }) => projectClaims(projectId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.meta.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  const status = (c: OfficeClaim) => (
    <Chip tone={TONE[c.status]}>{t(`claim_status.${c.status}`)}</Chip>
  );
  const columns: DataTableExtendedColumn<OfficeClaim>[] = [
    {
      id: 'volunteer',
      header: t('account.claims.volunteer'),
      cell: (c) => c.volunteerName,
      isRowHeader: true,
    },
    { id: 'status', header: t('account.claims.status'), cell: status },
    {
      id: 'total',
      header: t('account.claims.total'),
      cell: (c) => taka(c.total, locale),
      numeric: true,
    },
    {
      id: 'verified',
      header: t('account.claims.verified'),
      cell: (c) => (c.verifiedTotal === null ? '—' : taka(c.verifiedTotal, locale)),
      numeric: true,
      priority: 2,
    },
    {
      id: 'sent',
      header: t('account.claims.sent'),
      cell: (c) => (c.submittedAt ? formatDate(c.submittedAt) : '—'),
      priority: 2,
    },
    {
      id: 'decided_by',
      header: t('account.claims.decided_by'),
      cell: (c) => c.decidedByName ?? '—',
      priority: 3,
    },
  ];

  return (
    <>
      <DataTable
        title={t('account.claims.title')}
        label={t('account.claims.title')}
        columns={columns}
        rows={rows}
        getRowId={(c) => c.id}
        rowLabel={(c) => c.volunteerName}
        loading={list.isPending}
        error={
          list.error ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : undefined
        }
        emptyTitle={t('account.claims.empty')}
        cardRenderer={(c) => (
          <div className="admin-permission-card">
            <strong>{c.volunteerName}</strong>
            <span>
              {taka(c.total, locale)}
              {c.submittedAt ? ` · ${formatDate(c.submittedAt)}` : ''}
            </span>
            {status(c)}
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
          {t('account.more')}
        </Button>
      )}
    </>
  );
}
