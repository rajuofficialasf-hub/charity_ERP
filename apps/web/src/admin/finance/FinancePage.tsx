import { CLAIM_STATES, PAYMENT_TYPES } from '@css/shared/expenses';
import { PROJECT_STATUSES } from '@css/shared/projects';
import {
  Button,
  DataTable,
  DateField,
  FilterBar,
  type FilterChip,
  LinkButton,
  Page,
  SelectField,
  Tabs,
} from '@/ui';
import { type Locale, localized } from '@css/shared/i18n';
import { useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useReferenceList } from '../../features/expenses/expenses-api';
import { ExportButton } from '../../features/exports/ExportButton';
import { useAuth } from '../../lib/auth';
import { ForbiddenContent } from '../AdminLayout';
import { PAYMENT_METHOD_LIST } from '../expenses/office-claims-api';
import { canExportFinance, canSeeFinance } from '../roles';
import { useCursorList } from '../use-cursor-list';
import {
  FINANCE_KEY,
  FINANCE_LISTS,
  type FinanceFilters,
  type FinanceList,
  financePage,
  type FinanceRows,
  type PagedFinanceList,
} from './finance-api';
import { useFinanceColumns } from './finance-columns';
import { FundSourcesTab } from './FundSourcesTab';

/** The filter each list keeps in the address beside the day range. */
const CHOICE: Record<PagedFinanceList, 'status' | 'type'> = {
  budgets: 'status',
  expense_claims: 'status',
  payments: 'type',
  vouchers: 'status',
};

/** The states (or, for payments, the kinds) a list offers as one-tap choices. */
const CHOICES: Record<PagedFinanceList, readonly string[]> = {
  budgets: PROJECT_STATUSES,
  expense_claims: CLAIM_STATES.filter((s) => s !== 'draft'),
  payments: PAYMENT_TYPES,
  vouchers: ['submitted', 'verified', 'rejected'],
};

const FILTER_KEYS = ['from', 'to', 'status', 'type', 'methodCode', 'programId', 'year'] as const;

/**
 * The money of every project the reader reaches (docs/ui/SCREENS.md, "Accounts and payments"): the
 * budgets, the volunteers' expense claims, the payments and the vouchers, and the money summed by
 * fund source, each in its own tab with
 * its filters in the address and, for the holders of the money's export, its export. Every holder
 * of a project's account reads here; nothing on the page writes, and the server decides each
 * list's rows.
 */
export function FinancePage() {
  const { me } = useAuth();
  const t = useTranslations('admin.money.finance');
  const [params, setParams] = useSearchParams();
  if (!me) return null;
  if (!canSeeFinance(me)) return <ForbiddenContent />;
  const tab = (FINANCE_LISTS as readonly string[]).includes(params.get('tab') ?? '')
    ? (params.get('tab') as FinanceList)
    : 'budgets';
  const filters: FinanceFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    // eslint-disable-next-line security/detect-object-injection -- a key of the constant list
    if (value) filters[key] = value;
  }
  const change = (next: FinanceFilters) => {
    const merged = { ...filters, ...next };
    const kept = Object.entries(merged).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    );
    setParams(
      { ...(tab === 'budgets' ? {} : { tab }), ...Object.fromEntries(kept) },
      {
        replace: true,
      },
    );
  };

  const clear = () => setParams(tab === 'budgets' ? {} : { tab }, { replace: true });

  return (
    <>
      <DocumentTitle title={t('title')} />
      <Page title={t('title')} description={t('description')} documentTitle={false} />
      <Tabs
        label={t('tabs.label')}
        value={tab}
        // a tab's filters are its own, so another tab starts with none
        onChange={(id) => setParams(id === 'budgets' ? {} : { tab: id }, { replace: true })}
        items={FINANCE_LISTS.map((list) => ({
          value: list,
          label: t(`tabs.${list}`),
          content: list === tab ? tabOf(list, filters, change, clear) : null,
        }))}
      />
    </>
  );
}

/** The tab of one list, each with its own row type. */
function tabOf(
  list: FinanceList,
  filters: FinanceFilters,
  onChange: (next: FinanceFilters) => void,
  onClear: () => void,
) {
  const props = { filters, onChange, onClear };
  switch (list) {
    case 'budgets':
      return <FinanceTab list="budgets" {...props} />;
    case 'expense_claims':
      return <FinanceTab list="expense_claims" {...props} />;
    case 'payments':
      return <FinanceTab list="payments" {...props} />;
    case 'vouchers':
      return <FinanceTab list="vouchers" {...props} />;
    case 'fund_sources':
      return <FundSourcesTab {...props} />;
  }
}

/** One list: its filters, its export, and its rows read page by page. */
function FinanceTab<L extends PagedFinanceList>({
  list,
  filters,
  onChange,
  onClear,
}: {
  list: L;
  filters: FinanceFilters;
  onChange: (next: FinanceFilters) => void;
  onClear: () => void;
}) {
  const { me } = useAuth();
  const t = useTranslations('admin.money');
  const tf = useTranslations('admin.money.finance');
  const tp = useTranslations('admin.projects.status');
  const locale = useLocale() as Locale;
  const methods = useReferenceList(PAYMENT_METHOD_LIST);
  const { columns, rowLabel, card } = useFinanceColumns();
  const { list: page, rows } = useCursorList<FinanceRows[L]>(
    [...FINANCE_KEY, list, filters],
    (cursor) => financePage(list, filters, cursor),
  );
  // eslint-disable-next-line security/detect-object-injection -- a list of the constant tables
  const choice = CHOICE[list];
  // eslint-disable-next-line security/detect-object-injection -- a list of the constant tables
  const choices = CHOICES[list];
  const chips: FilterChip[] = [
    { id: 'all', label: tf('filter.all') },
    ...choices.map((id) => ({
      id,
      label:
        list === 'budgets'
          ? tp(id as (typeof PROJECT_STATUSES)[number])
          : list === 'payments'
            ? t(`payment_type.${id as (typeof PAYMENT_TYPES)[number]}`)
            : list === 'vouchers'
              ? t(`voucher_status.${id as 'submitted' | 'verified' | 'rejected'}`)
              : t(`claim_status.${id as (typeof CLAIM_STATES)[number]}`),
    })),
  ];
  const listName = tf(`tabs.${list as FinanceList}`);
  const rangeError =
    filters.from && filters.to && filters.from > filters.to ? tf('filter.range') : undefined;

  const toolbar = (
    <FilterBar
      chips={chips}
      // eslint-disable-next-line security/detect-object-injection -- the list's own filter key
      activeChip={filters[choice] ?? 'all'}
      onChipChange={(id) => onChange({ [choice]: id === 'all' ? undefined : id })}
      onClearFilters={onClear}
    >
      {list === 'budgets' ? null : (
        <>
          <DateField
            label={tf('filter.from')}
            value={filters.from ?? ''}
            onChange={(from) => onChange({ from: from || undefined })}
            error={rangeError}
          />
          <DateField
            label={tf('filter.to')}
            value={filters.to ?? ''}
            onChange={(to) => onChange({ to: to || undefined })}
          />
        </>
      )}
      {list === 'payments' ? (
        <SelectField
          label={tf('filter.method')}
          value={filters.methodCode ?? ''}
          onChange={(methodCode) => onChange({ methodCode: methodCode || undefined })}
          options={[
            { value: '', label: tf('filter.any_method') },
            ...(methods.data ?? []).map((m) => ({
              value: m.code,
              label: localized(m.label, locale),
            })),
          ]}
        />
      ) : null}
    </FilterBar>
  );

  return (
    <>
      <DataTable
        title={listName}
        label={listName}
        actions={
          me && canExportFinance(me) ? <ExportButton list={list} filters={filters} /> : undefined
        }
        toolbar={toolbar}
        // eslint-disable-next-line security/detect-object-injection -- a list of the constant tables
        columns={columns[list]}
        rows={rows}
        getRowId={(row) => row.id}
        // eslint-disable-next-line security/detect-object-injection -- a list of the constant tables
        rowLabel={rowLabel[list]}
        // eslint-disable-next-line security/detect-object-injection -- a list of the constant tables
        cardRenderer={card[list]}
        rowActions={
          list === 'expense_claims'
            ? (row) => (
                <LinkButton variant="secondary" to={`/admin/expense-claims/${row.id}`}>
                  {t('claim.open')}
                </LinkButton>
              )
            : undefined
        }
        loading={page.isPending}
        error={
          page.error && !rangeError ? (
            <LoadError error={page.error} onRetry={() => void page.refetch()} />
          ) : undefined
        }
        emptyTitle={rangeError ?? tf('empty')}
      />
      {page.hasNextPage && (
        <Button
          variant="text"
          size="small"
          loading={page.isFetchingNextPage}
          onClick={() => void page.fetchNextPage()}
        >
          {tf('more', { list: listName })}
        </Button>
      )}
    </>
  );
}
