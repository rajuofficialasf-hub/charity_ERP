import { formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Chip, type ColorTone, type DataTableExtendedColumn, Stack } from '@/ui';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { taka } from '../../features/expenses/amounts';
import { CLAIM_TONE, useReferenceName } from '../../features/expenses/expenses-api';
import { PAYMENT_METHOD_LIST } from '../expenses/office-claims-api';
import { ProjectStatusBadge } from '../projects/ProjectStatusBadge';
import type {
  FinanceClaim,
  FinancePayment,
  FinanceProject,
  FinanceRows,
  FinanceVoucher,
  PagedFinanceList,
} from './finance-api';

type Project = Pick<FinanceProject, 'code' | 'year' | 'name'>;

export const VOUCHER_TONE: Readonly<Record<FinanceVoucher['status'], ColorTone>> = {
  submitted: 'warning',
  verified: 'success',
  rejected: 'error',
};

/** A project as a finance row names it: its code and year, then its name. */
export const projectName = (p: Project, locale: Locale) =>
  `${p.code} ${p.year} · ${localized(p.name, locale)}`;

/** The columns of each finance list, and the name and the short card of one row. */
export function useFinanceColumns() {
  const t = useTranslations('admin.money');
  const tc = useTranslations('admin.money.finance.col');
  const tf = useTranslations('admin.projects.setup.source');
  const locale = useLocale() as Locale;
  const method = useReferenceName(PAYMENT_METHOD_LIST);
  const money = (amount: string) => taka(amount, locale);
  const project = <R extends { project: Project }>(): DataTableExtendedColumn<R> => ({
    id: 'project',
    header: tc('project'),
    cell: (r) => projectName(r.project, locale),
  });

  const budgets: DataTableExtendedColumn<FinanceProject>[] = [
    {
      id: 'project',
      header: tc('project'),
      cell: (p) => projectName(p, locale),
      isRowHeader: true,
    },
    {
      id: 'program',
      header: tc('program'),
      cell: (p) => localized(p.programName, locale),
      priority: 3,
    },
    {
      id: 'status',
      header: tc('status'),
      cell: (p) => <ProjectStatusBadge status={p.status} />,
    },
    {
      id: 'fund',
      header: tc('fund'),
      cell: (p) =>
        p.fund
          ? p.fund.label
            ? `${tf(p.fund.source)} · ${p.fund.label}`
            : tf(p.fund.source)
          : '—',
      priority: 3,
    },
    {
      id: 'planned',
      header: tc('planned'),
      cell: (p) => (p.planned === null ? tc('no_plan') : money(p.planned)),
      numeric: true,
    },
    { id: 'used', header: tc('used'), cell: (p) => money(p.used), numeric: true, priority: 2 },
    { id: 'remaining', header: tc('remaining'), cell: (p) => money(p.remaining), numeric: true },
    {
      id: 'claimed',
      header: tc('claimed'),
      cell: (p) => money(p.expenseClaimed),
      numeric: true,
      priority: 2,
    },
    {
      id: 'paid',
      header: tc('paid'),
      cell: (p) => money(p.expensePaid),
      numeric: true,
      priority: 2,
    },
  ];

  const claimStatus = (c: FinanceClaim) => (
    <Chip tone={CLAIM_TONE[c.status]}>{t(`claim_status.${c.status}`)}</Chip>
  );
  const claims: DataTableExtendedColumn<FinanceClaim>[] = [
    { id: 'volunteer', header: tc('volunteer'), cell: (c) => c.volunteerName, isRowHeader: true },
    project<FinanceClaim>(),
    { id: 'status', header: tc('status'), cell: claimStatus },
    { id: 'total', header: tc('total'), cell: (c) => money(c.total), numeric: true },
    {
      id: 'verified',
      header: tc('verified'),
      cell: (c) => (c.verifiedTotal === null ? '—' : money(c.verifiedTotal)),
      numeric: true,
      priority: 2,
    },
    {
      id: 'sent',
      header: tc('sent'),
      cell: (c) => (c.submittedAt ? formatDate(c.submittedAt) : '—'),
      priority: 2,
    },
  ];

  const payments: DataTableExtendedColumn<FinancePayment>[] = [
    {
      id: 'transaction',
      header: tc('transaction'),
      cell: (p) => p.transactionId ?? tc('no_transaction'),
      isRowHeader: true,
    },
    project<FinancePayment>(),
    { id: 'paid_on', header: tc('paid_on'), cell: (p) => formatDate(p.paidOn) },
    {
      id: 'type',
      header: tc('type'),
      // a cancelled record of returned money stays in the list, marked: it counts no more
      cell: (p) =>
        p.cancelled ? (
          <Stack direction="row" gap={1} align="center" wrap>
            {t(`payment_type.${p.type}`)}
            <Chip tone="neutral">{t('payment_cancelled')}</Chip>
          </Stack>
        ) : (
          t(`payment_type.${p.type}`)
        ),
      priority: 2,
    },
    { id: 'amount', header: tc('amount'), cell: (p) => money(p.amount), numeric: true },
    { id: 'method', header: tc('method'), cell: (p) => method(p.methodCode) },
    { id: 'recorded_by', header: tc('recorded_by'), cell: (p) => p.recordedByName, priority: 3 },
  ];

  const voucherStatus = (v: FinanceVoucher) => (
    <Chip tone={VOUCHER_TONE[v.status]}>{t(`voucher_status.${v.status}`)}</Chip>
  );
  const vouchers: DataTableExtendedColumn<FinanceVoucher>[] = [
    {
      id: 'submitted_by',
      header: tc('submitted_by'),
      cell: (v) => v.submittedByName,
      isRowHeader: true,
    },
    project<FinanceVoucher>(),
    { id: 'kind', header: tc('kind'), cell: (v) => t(`voucher_kind.${v.kind}`), priority: 2 },
    { id: 'amount', header: tc('amount'), cell: (v) => money(v.amount), numeric: true },
    { id: 'status', header: tc('status'), cell: voucherStatus },
    {
      id: 'submitted',
      header: tc('submitted'),
      cell: (v) => formatDate(v.createdAt),
      priority: 2,
    },
  ];

  const columns: { [L in PagedFinanceList]: DataTableExtendedColumn<FinanceRows[L]>[] } = {
    budgets,
    expense_claims: claims,
    payments,
    vouchers,
  };

  /** A row's name, for its actions and its card. */
  const rowLabel: { [L in PagedFinanceList]: (row: FinanceRows[L]) => string } = {
    budgets: (p) => projectName(p, locale),
    expense_claims: (c) => c.volunteerName,
    payments: (p) => `${money(p.amount)} · ${formatDate(p.paidOn)}`,
    vouchers: (v) => v.submittedByName,
  };

  /** A row on a phone: its name, the project, the figure and the state. */
  const card: { [L in PagedFinanceList]: (row: FinanceRows[L]) => ReactNode } = {
    budgets: (p) => (
      <div className="admin-permission-card">
        <strong>{projectName(p, locale)}</strong>
        <span>
          {tc('remaining')}: {money(p.remaining)}
        </span>
        <ProjectStatusBadge status={p.status} />
      </div>
    ),
    expense_claims: (c) => (
      <div className="admin-permission-card">
        <strong>{c.volunteerName}</strong>
        <span>{projectName(c.project, locale)}</span>
        <span>{money(c.total)}</span>
        {claimStatus(c)}
      </div>
    ),
    payments: (p) => (
      <div className="admin-permission-card">
        <strong>{p.transactionId ?? tc('no_transaction')}</strong>
        <span>{projectName(p.project, locale)}</span>
        <span>
          {money(p.amount)} · {method(p.methodCode)} · {formatDate(p.paidOn)}
        </span>
      </div>
    ),
    vouchers: (v) => (
      <div className="admin-permission-card">
        <strong>{v.submittedByName}</strong>
        <span>{projectName(v.project, locale)}</span>
        <span>{money(v.amount)}</span>
        {voucherStatus(v)}
      </div>
    ),
  };

  return { columns, rowLabel, card };
}
