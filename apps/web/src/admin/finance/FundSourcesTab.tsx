import { type Locale, localized } from '@css/shared/i18n';
import { DataTable, type DataTableExtendedColumn, FilterBar, SelectField } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../components/LoadError';
import { ExportButton } from '../../features/exports/ExportButton';
import { taka } from '../../features/expenses/amounts';
import { useAuth } from '../../lib/auth';
import { programs, PROGRAMS_KEY } from '../programs/programs-api';
import { canExportFinance } from '../roles';
import { FINANCE_KEY, type FinanceFilters, fundSources, type FundTotal } from './finance-api';

/** The first year a project may have; the year filter offers each year from it to next year. */
const FIRST_YEAR = 2020;

/**
 * The money of the projects the reader reaches whole, summed by their fund: one row per kind of
 * fund and one per named donor, of a program and a year kept in the address. The advance and the
 * volunteers' expenses stand apart from the money used, as on each project's account.
 */
export function FundSourcesTab({
  filters,
  onChange,
  onClear,
}: {
  filters: FinanceFilters;
  onChange: (next: FinanceFilters) => void;
  onClear: () => void;
}) {
  const { me } = useAuth();
  const tf = useTranslations('admin.money.finance');
  const tc = useTranslations('admin.money.finance.col');
  const ts = useTranslations('admin.projects.setup.source');
  const locale = useLocale() as Locale;
  const asked = { programId: filters.programId, year: filters.year };
  const totals = useQuery({
    queryKey: [...FINANCE_KEY, 'fund_sources', asked],
    queryFn: () => fundSources(asked),
  });
  const programList = useQuery({ queryKey: PROGRAMS_KEY, queryFn: programs });
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear + 2 - FIRST_YEAR }, (_, i) => String(FIRST_YEAR + i));
  const money = (amount: string) => taka(amount, locale);
  const fundName = (row: FundTotal) =>
    row.label ? `${ts(row.source)} · ${row.label}` : ts(row.source);

  const columns: DataTableExtendedColumn<FundTotal>[] = [
    { id: 'fund', header: tc('fund'), cell: fundName, isRowHeader: true },
    { id: 'projects', header: tc('projects'), cell: (r) => String(r.projects), numeric: true },
    { id: 'planned', header: tc('planned'), cell: (r) => money(r.planned), numeric: true },
    {
      id: 'allocated',
      header: tc('allocated'),
      cell: (r) => money(r.allocated),
      numeric: true,
      priority: 3,
    },
    { id: 'used', header: tc('used'), cell: (r) => money(r.used), numeric: true },
    { id: 'remaining', header: tc('remaining'), cell: (r) => money(r.remaining), numeric: true },
    {
      id: 'advance',
      header: tc('advance'),
      cell: (r) => money(r.advance),
      numeric: true,
      priority: 2,
    },
    {
      id: 'claimed',
      header: tc('claimed'),
      cell: (r) => money(r.expenseClaimed),
      numeric: true,
      priority: 2,
    },
    {
      id: 'paid',
      header: tc('paid'),
      cell: (r) => money(r.expensePaid),
      numeric: true,
      priority: 2,
    },
  ];

  const listName = tf('tabs.fund_sources');
  return (
    <DataTable
      title={listName}
      label={listName}
      actions={
        me && canExportFinance(me) ? (
          <ExportButton list="fund_sources" filters={asked} />
        ) : undefined
      }
      toolbar={
        <FilterBar onClearFilters={onClear}>
          <SelectField
            label={tf('filter.program')}
            value={filters.programId ?? ''}
            options={[
              { value: '', label: tf('filter.any_program') },
              ...(programList.data ?? []).map((p) => ({
                value: p.id,
                label: localized(p.name, locale),
              })),
            ]}
            onChange={(programId) => onChange({ programId: programId || undefined })}
          />
          <SelectField
            label={tf('filter.year')}
            value={filters.year ?? ''}
            searchable={false}
            options={[
              { value: '', label: tf('filter.any_year') },
              ...years.map((y) => ({ value: y, label: y })),
            ]}
            onChange={(year) => onChange({ year: year || undefined })}
          />
        </FilterBar>
      }
      columns={columns}
      rows={totals.data ?? []}
      getRowId={(row) => (row.label ? `${row.source}:${row.label}` : row.source)}
      rowLabel={fundName}
      cardRenderer={(row) => (
        <div className="admin-permission-card">
          <strong>{fundName(row)}</strong>
          <span>
            {tc('used')}: {money(row.used)}
          </span>
          <span>
            {tc('remaining')}: {money(row.remaining)}
          </span>
        </div>
      )}
      loading={totals.isPending}
      error={
        totals.error ? (
          <LoadError error={totals.error} onRetry={() => void totals.refetch()} />
        ) : undefined
      }
      emptyTitle={tf('empty')}
    />
  );
}
