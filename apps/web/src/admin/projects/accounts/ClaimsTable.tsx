import { formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Chip, DataTable, type DataTableExtendedColumn, LinkButton } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { CLAIM_TONE } from '../../../features/expenses/expenses-api';
import { useCursorList } from '../../use-cursor-list';
import { claimsKey, type OfficeClaim, projectClaims } from './accounts-api';
import { taka } from '../../../features/expenses/amounts';

/** The claims sent by the volunteers of the caller's areas, newest first, with each decision. */
export function ClaimsTable({ projectId }: { projectId: string }) {
  const t = useTranslations('admin.money');
  const locale = useLocale() as Locale;
  const { list, rows } = useCursorList(claimsKey(projectId), (cursor) =>
    projectClaims(projectId, cursor),
  );

  const status = (c: OfficeClaim) => (
    <Chip tone={CLAIM_TONE[c.status]}>{t(`claim_status.${c.status}`)}</Chip>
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
        rowActions={(c) => (
          <LinkButton variant="secondary" to={`/admin/expense-claims/${c.id}`}>
            {t('claim.open')}
          </LinkButton>
        )}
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
          {t('account.claims.more')}
        </Button>
      )}
    </>
  );
}
