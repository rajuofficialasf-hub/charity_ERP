import type { Locale } from '@css/shared/i18n';
import { LEDGER_BUCKETS } from '@css/shared/projects';
import { DataTable, type DataTableExtendedColumn } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { LedgerBucket } from '../../../api/schemas';
import type { ProjectAccount } from './accounts-api';
import { taka } from '../../../features/expenses/amounts';

/** Every bucket of the project's ledger with its sum. */
export function BucketTable({ account }: { account: ProjectAccount }) {
  const t = useTranslations('admin.money');
  const locale = useLocale() as Locale;
  // eslint-disable-next-line security/detect-object-injection -- a bucket of the constant list
  const rows = LEDGER_BUCKETS.map((bucket) => ({ bucket, amount: account.buckets[bucket] }));
  const columns: DataTableExtendedColumn<{ bucket: LedgerBucket; amount: string }>[] = [
    {
      id: 'bucket',
      header: t('account.buckets.bucket'),
      cell: (r) => t(`bucket.${r.bucket}`),
      isRowHeader: true,
    },
    {
      id: 'amount',
      header: t('account.buckets.amount'),
      cell: (r) => taka(r.amount, locale),
      numeric: true,
    },
  ];
  return (
    <DataTable
      title={t('account.buckets.title')}
      label={t('account.buckets.title')}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.bucket}
      rowLabel={(r) => t(`bucket.${r.bucket}`)}
      dense
    />
  );
}
