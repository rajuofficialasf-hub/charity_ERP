import { FINANCE_LISTS, type FinanceList } from '@css/shared/exports';
import { api } from '../../api/client';
import type {
  FinanceClaim,
  FinancePayment,
  FinanceProject,
  FinanceVoucher,
} from '../../api/schemas';
import { listQuery } from '../list-query';

export type { FinanceClaim, FinancePayment, FinanceProject, FinanceVoucher };
export { FINANCE_LISTS, type FinanceList };

export const FINANCE_KEY = ['admin', 'finance'] as const;

/** The filters a list sends as the page holds them: the day range and the list's own choice. */
export type FinanceFilters = Partial<
  Record<'from' | 'to' | 'status' | 'type' | 'methodCode', string>
>;

/** The rows of each list, as its route answers them. */
export interface FinanceRows {
  budgets: FinanceProject;
  expense_claims: FinanceClaim;
  payments: FinancePayment;
  vouchers: FinanceVoucher;
}

const FINANCE_PATHS: Readonly<Record<FinanceList, string>> = {
  budgets: '/finance/projects',
  expense_claims: '/finance/expense-claims',
  payments: '/finance/payments',
  vouchers: '/finance/vouchers',
};

type Page<L extends FinanceList> = { data: FinanceRows[L][]; meta: { nextCursor?: string | null } };

/** A page of a finance list with its filters, newest first. */
export function financePage<L extends FinanceList>(
  list: L,
  filters: FinanceFilters,
  cursor: string | null,
): Promise<Page<L>> {
  const query = listQuery({ ...filters, limit: '50', cursor: cursor ?? undefined });
  // the list decides the row type; each route answers its own
  // eslint-disable-next-line security/detect-object-injection -- a key of the constant table
  return api(`${FINANCE_PATHS[list]}${query}`, { envelope: true }) as Promise<Page<L>>;
}
