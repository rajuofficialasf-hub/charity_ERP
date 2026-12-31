import { FINANCE_LISTS, type FinanceList } from '@css/shared/exports';
import { api } from '../../api/client';
import type {
  FinanceClaim,
  FinancePayment,
  FinanceProject,
  FinanceVoucher,
  FundTotal,
} from '../../api/schemas';
import { listQuery } from '../list-query';

export type { FinanceClaim, FinancePayment, FinanceProject, FinanceVoucher, FundTotal };
export { FINANCE_LISTS, type FinanceList };

export const FINANCE_KEY = ['admin', 'finance'] as const;

/**
 * The filters a list sends as the page holds them: the day range and the list's own choice, and
 * the program and year of the money by fund source.
 */
export type FinanceFilters = Partial<
  Record<'from' | 'to' | 'status' | 'type' | 'methodCode' | 'programId' | 'year', string>
>;

/** What the page hands each tab: its filters from the address, a change of them, and their clear. */
export interface FinanceTabProps {
  filters: FinanceFilters;
  onChange: (next: FinanceFilters) => void;
  onClear: () => void;
}

/** The lists read page by page, a row per record; the money by fund source is one sum per fund. */
export type PagedFinanceList = Exclude<FinanceList, 'fund_sources'>;

/** The rows of each list, as its route answers them. */
export interface FinanceRows {
  budgets: FinanceProject;
  expense_claims: FinanceClaim;
  payments: FinancePayment;
  vouchers: FinanceVoucher;
}

type Page<L extends PagedFinanceList> = {
  data: FinanceRows[L][];
  meta: { nextCursor?: string | null };
};

/** A page of a finance list with its filters, newest first. */
export function financePage<L extends PagedFinanceList>(
  list: L,
  filters: FinanceFilters,
  cursor: string | null,
): Promise<Page<L>> {
  const query = listQuery({ ...filters, limit: '50', cursor: cursor ?? undefined });
  // the list decides the row type; each route answers its own
  const read = (reply: Promise<unknown>) => reply as Promise<Page<L>>;
  switch (list) {
    case 'budgets':
      return read(api(`/finance/projects${query}`, { envelope: true }));
    case 'expense_claims':
      return read(api(`/finance/expense-claims${query}`, { envelope: true }));
    case 'payments':
      return read(api(`/finance/payments${query}`, { envelope: true }));
    default:
      return read(api(`/finance/vouchers${query}`, { envelope: true }));
  }
}

/** The money of the projects the reader reaches whole, summed by fund, of a program and year. */
export const fundSources = (filters: Pick<FinanceFilters, 'programId' | 'year'>) =>
  api<FundTotal[]>(`/finance/fund-sources${listQuery(filters)}`);
