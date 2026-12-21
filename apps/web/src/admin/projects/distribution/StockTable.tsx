import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  Card,
  Chip,
  DataTable,
  type DataTableExtendedColumn,
  Grid,
  IconButton,
  Skeleton,
  StatCard,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { projectStock, stockKey, type ProjectStock, type VolunteerStock } from './distribution-api';

/**
 * The project's stock account in the caller's areas: the sum on top, each volunteer's account
 * below with the remaining figure they gave and whether the office checked it.
 */
export function StockTable({
  projectId,
  title,
  named = false,
  onVerify,
  onRecord,
}: {
  projectId: string;
  /** The heading of the sum, where the page names the account itself. */
  title?: string;
  /** Whether the table of the volunteers carries its name as a heading: on the tab of its own. */
  named?: boolean;
  /** Given while the caller may verify a remaining figure. */
  onVerify?: (account: VolunteerStock) => void;
  /** Given while the caller may record a row for a volunteer. */
  onRecord?: (account: VolunteerStock) => void;
}) {
  const t = useTranslations('distribution.office');
  const ts = useTranslations('distribution.stock');
  const locale = useLocale() as Locale;
  const stock = useQuery({ queryKey: stockKey(projectId), queryFn: () => projectStock(projectId) });
  const count = (n: number) => formatCount(n, locale);

  const remainder = (a: VolunteerStock) =>
    !a.remainder ? (
      <Chip tone="neutral">{t('remainder.none')}</Chip>
    ) : (
      <Chip tone={a.remainder.verifiedAt ? 'success' : 'warning'}>
        {count(a.remainder.quantity)} ·{' '}
        {a.remainder.verifiedAt ? t('remainder.verified') : t('remainder.waiting')}
      </Chip>
    );
  const columns: DataTableExtendedColumn<VolunteerStock>[] = [
    {
      id: 'volunteer',
      header: t('column.volunteer'),
      cell: (a) => a.volunteerName,
      isRowHeader: true,
    },
    { id: 'sent', header: ts('sent'), cell: (a) => count(a.sent), numeric: true },
    { id: 'received', header: ts('received'), cell: (a) => count(a.received), numeric: true },
    {
      id: 'distributed',
      header: ts('distributed'),
      cell: (a) => count(a.distributed),
      numeric: true,
    },
    { id: 'remainder', header: t('column.remainder'), cell: remainder },
    {
      id: 'damaged',
      header: ts('damaged'),
      cell: (a) => count(a.damaged),
      numeric: true,
      priority: 2,
    },
    {
      id: 'balance',
      header: ts('difference'),
      cell: (a) => <Balance cells={a} />,
      priority: 2,
    },
  ];
  // a figure not yet verified can be verified; a running project takes a row for a volunteer
  const actions =
    onVerify || onRecord
      ? (a: VolunteerStock) => (
          <span>
            {onVerify && a.remainder && !a.remainder.verifiedAt ? (
              <IconButton
                label={t('verify_label', { name: a.volunteerName })}
                icon="clipboard-check"
                onClick={() => onVerify(a)}
              />
            ) : null}
            {onRecord ? (
              <IconButton
                label={t('record', { name: a.volunteerName })}
                icon="edit"
                onClick={() => onRecord(a)}
              />
            ) : null}
          </span>
        )
      : undefined;

  return (
    <>
      {stock.isPending ? (
        <Skeleton shape="card" />
      ) : stock.data ? (
        <Total total={stock.data.total} title={title} />
      ) : null}
      <DataTable
        title={named ? t('stock_table') : undefined}
        label={t('stock_table')}
        columns={columns}
        rows={stock.data?.volunteers ?? []}
        getRowId={(a) => a.volunteerId}
        rowLabel={(a) => a.volunteerName}
        loading={stock.isPending}
        error={
          stock.error ? (
            <LoadError error={stock.error} onRetry={() => void stock.refetch()} />
          ) : undefined
        }
        emptyTitle={t('stock_empty')}
        rowActions={actions}
        cardRenderer={(a) => (
          <div className="admin-permission-card">
            <strong>{a.volunteerName}</strong>
            <span>
              {ts('sent')} {count(a.sent)} · {ts('received')} {count(a.received)} ·{' '}
              {ts('distributed')} {count(a.distributed)}
            </span>
            {remainder(a)}
            <Balance cells={a} />
          </div>
        )}
      />
    </>
  );
}

/** The project's sum over the volunteers the caller reaches. */
function Total({ total, title }: { total: ProjectStock['total']; title?: string }) {
  const t = useTranslations('distribution.office');
  const ts = useTranslations('distribution.stock');
  const locale = useLocale() as Locale;
  const count = (n: number) => formatCount(n, locale);
  const heading = title ?? t('total');
  // named by its title, so its figures are read as one place
  return (
    <section aria-label={heading}>
      <Card title={heading} icon="package" action={<Balance cells={total} />}>
        <Grid columns={{ base: 2, sm: 3, lg: 6 }} gap={2}>
          <StatCard label={ts('sent')} value={count(total.sent)} />
          <StatCard label={ts('received')} value={count(total.received)} />
          <StatCard label={ts('distributed')} value={count(total.distributed)} tone="success" />
          <StatCard label={ts('remaining')} value={count(total.remaining)} />
          <StatCard label={ts('damaged')} value={count(total.damaged)} />
          <StatCard
            label={ts('difference')}
            value={count(total.difference)}
            tone={total.balanced ? undefined : 'error'}
            variant={total.balanced ? 'plain' : 'tinted'}
          />
        </Grid>
      </Card>
    </section>
  );
}

/** Whether an account balances: what was received equals what went out and what is left. */
function Balance({ cells }: { cells: { balanced: boolean; difference: number } }) {
  const ts = useTranslations('distribution.stock');
  const locale = useLocale() as Locale;
  return cells.balanced ? (
    <Chip tone="success">{ts('balanced')}</Chip>
  ) : (
    <Chip tone="error">
      {ts('unbalanced')} · {formatCount(cells.difference, locale)}
    </Chip>
  );
}
