import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import type { FinancePayment, FinanceProject, FundTotal } from '../../api/schemas';
import { FinancePage } from './FinancePage';

// The Finance Team's page of every project's money: four lists and the money by fund source, their
// filters in the address and nothing that writes. Test data only.
const FINANCE: Me = { ...ME, roles: ['finance_team'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const MEDIA: Me = { ...ME, roles: ['media_team'] };
const PROJECT = '01900000-0000-7000-8000-0000000000c1';
const ref = { code: 'IFT', year: 2026, name: { bn: 'ইফতার', en: 'Iftar' } };

const BUDGET: FinanceProject = {
  id: PROJECT,
  ...ref,
  programName: { bn: 'মানবিক সহায়তা', en: 'Humanitarian' },
  status: 'active',
  fund: { source: 'sadaqah', label: null },
  planned: '900000.00',
  allocated: '900000.00',
  approved: '12000.00',
  spent: '6000.00',
  used: '4000.00',
  remaining: '896000.00',
  expenseClaimed: '800.00',
  expensePaid: '750.00',
};
const PAYMENT: FinancePayment = {
  id: '01900000-0000-7000-8000-0000000000a9',
  projectId: PROJECT,
  applicationId: null,
  expenseClaimId: '01900000-0000-7000-8000-0000000000d1',
  type: 'volunteer_reimbursement',
  paidOn: '2026-12-05',
  amount: '750.00',
  methodCode: 'bkash',
  transactionId: 'BK7Q2X9ZP1',
  recordedByName: 'নাসির আহমেদ',
  reconciledAt: null,
  cancelled: null,
  createdAt: '2026-12-05T08:00:00.000Z',
  project: ref,
};
const ZAKAT: FundTotal = {
  source: 'zakat',
  label: null,
  projects: 2,
  planned: '500000.00',
  allocated: '500000.00',
  used: '120000.00',
  remaining: '380000.00',
  advance: '40000.00',
  expenseClaimed: '900.00',
  expensePaid: '600.00',
};
const DONOR: FundTotal = { ...ZAKAT, source: 'donor', label: 'নমুনা ট্রাস্ট', projects: 1 };
const PROGRAM = '01900000-0000-7000-8000-0000000000f1';
const METHODS = [
  {
    code: 'bkash',
    label: { bn: 'বিকাশ', en: 'bKash' },
    active: true,
    sortOrder: 1,
    system: false,
    kind: null,
  },
];

/** The four lists, each answering one page; the queries each list was read with, in order. */
function serve() {
  const reads: { list: string; query: string }[] = [];
  const list = (name: string, rows: unknown[]) =>
    http.get(`*/api/v1/finance/${name}`, ({ request }) => {
      reads.push({ list: name, query: new URL(request.url).search });
      return HttpResponse.json({ data: rows, meta: { nextCursor: null } });
    });
  server.use(
    list('projects', [BUDGET]),
    list('expense-claims', []),
    list('payments', [PAYMENT]),
    list('vouchers', []),
    http.get('*/api/v1/finance/fund-sources', ({ request }) => {
      const query = new URL(request.url).search;
      reads.push({ list: 'fund-sources', query });
      // a reader whose reach is by area alone reaches no project whole
      return HttpResponse.json({
        data: query.includes('year=2020') ? [] : [ZAKAT, DONOR],
        meta: {},
      });
    }),
    http.get('*/api/v1/programs', () =>
      HttpResponse.json({
        data: [{ id: PROGRAM, code: 'HUM', name: { bn: 'মানবিক সহায়তা', en: 'Humanitarian' } }],
        meta: {},
      }),
    ),
    http.get('*/api/v1/reference-lists/payment_method', () =>
      HttpResponse.json({ data: METHODS, meta: {} }),
    ),
  );
  return reads;
}

const open = (path = '/admin/finance') =>
  renderApp(<FinancePage />, 'bn', { path: '/admin/finance', initialPath: path });

beforeEach(() => {
  resetClientForTests();
});

describe("the Finance Team's page", () => {
  it('shows the budgets first, with the four tabs and no write button, without accessibility violations', async () => {
    refreshAs(FINANCE);
    serve();
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'হিসাব ও পরিশোধ' })).toBeVisible();
    const tabs = screen.getByRole('tablist', { name: 'হিসাবের তালিকা' });
    for (const name of ['বাজেট', 'খরচের দাবি', 'পরিশোধ', 'ভাউচার', 'উৎস অনুযায়ী'])
      expect(within(tabs).getByRole('tab', { name })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'বাজেট' });
    expect(await within(table).findByText('IFT 2026 · ইফতার')).toBeInTheDocument();
    expect(within(table).getByText('৳ 8,96,000')).toBeInTheDocument();
    // what the session has used, by its workflow, with what is left of the budget after it
    expect(within(table).getByRole('columnheader', { name: 'ব্যবহৃত' })).toBeInTheDocument();
    expect(within(table).getByText('৳ 4,000')).toBeInTheDocument();
    // the budgets filter by the project's state only
    expect(screen.getByRole('button', { name: 'বন্ধ হচ্ছে' })).toBeInTheDocument();
    expect(screen.queryAllByLabelText('শুরুর তারিখ')).toEqual([]);
    // reading and exporting only: no decision, payment or edit anywhere
    expect(screen.getByRole('button', { name: 'এক্সপোর্ট' })).toBeEnabled();
    for (const name of [/যাচাই/, /পরিশোধ লিখুন/, /সম্পাদনা/, /মুছুন/])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('reads the payments with their filters from the address and keeps a new choice there', async () => {
    const user = userEvent.setup();
    refreshAs(FINANCE);
    const reads = serve();
    open('/admin/finance?tab=payments&from=2026-12-01');
    const table = await screen.findByRole('table', { name: 'পরিশোধ' });
    expect(await within(table).findByText('BK7Q2X9ZP1')).toBeInTheDocument();
    expect(within(table).getByText('বিকাশ')).toBeInTheDocument();
    expect(reads.at(-1)).toEqual({ list: 'payments', query: '?from=2026-12-01&limit=50' });
    expect(screen.getByLabelText('পরিশোধের পদ্ধতি')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'অগ্রিম' }));
    await waitFor(() => expect(reads.at(-1)?.query).toBe('?from=2026-12-01&type=advance&limit=50'));
  });

  it('marks a cancelled record of returned money, which stays in the list', async () => {
    refreshAs(FINANCE);
    serve();
    const RETURN: FinancePayment = {
      ...PAYMENT,
      id: '01900000-0000-7000-8000-0000000000aa',
      applicationId: '01900000-0000-7000-8000-0000000000e1',
      expenseClaimId: null,
      type: 'advance_return',
      transactionId: 'RET77A',
    };
    server.use(
      http.get('*/api/v1/finance/payments', () =>
        HttpResponse.json({
          data: [
            RETURN,
            {
              ...RETURN,
              id: '01900000-0000-7000-8000-0000000000ab',
              transactionId: 'RETWRONG1',
              cancelled: {
                at: '2026-12-06T08:00:00.000Z',
                byName: 'সালমা খাতুন',
                reason: 'ভুল অঙ্ক লেখা হয়েছিল',
              },
            },
          ],
          meta: { nextCursor: null },
        }),
      ),
    );
    open('/admin/finance?tab=payments');
    const table = await screen.findByRole('table', { name: 'পরিশোধ' });
    const kept = (await within(table).findByText('RET77A')).closest('tr')!;
    expect(within(kept).getByText('অগ্রিমের ফেরত')).toBeInTheDocument();
    expect(within(kept).queryByText('বাতিল')).not.toBeInTheDocument();
    const cancelled = within(table).getByText('RETWRONG1').closest('tr')!;
    expect(within(cancelled).getByText('অগ্রিমের ফেরত')).toBeInTheDocument();
    expect(within(cancelled).getByText('বাতিল')).toBeInTheDocument();
  });

  it('shows the empty claims and vouchers with their own filters', async () => {
    const user = userEvent.setup();
    refreshAs(FINANCE);
    serve();
    open();
    await user.click(await screen.findByRole('tab', { name: 'খরচের দাবি' }));
    expect(await screen.findByText('এই ফিল্টারে কিছু পাওয়া যায়নি।')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'যাচাইয়ের অপেক্ষায়' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('শুরুর তারিখ').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('tab', { name: 'ভাউচার' }));
    expect(await screen.findByRole('table', { name: 'ভাউচার' })).toBeInTheDocument();
  });

  it('sums the money by fund source, the advance and the volunteers expenses apart', async () => {
    refreshAs(FINANCE);
    serve();
    const { container } = open('/admin/finance?tab=fund_sources');
    const table = await screen.findByRole('table', { name: 'উৎস অনুযায়ী' });
    const zakat = (await within(table).findByText('যাকাত')).closest('tr')!;
    expect(within(zakat).getByText('৳ 1,20,000')).toBeInTheDocument();
    expect(within(zakat).getByText('৳ 40,000')).toBeInTheDocument();
    expect(within(zakat).getByText('৳ 900')).toBeInTheDocument();
    // a named donor is a fund of its own
    expect(within(table).getByText('নির্দিষ্ট দাতা · নমুনা ট্রাস্ট')).toBeInTheDocument();
    for (const name of ['অগ্রিম', 'ব্যবহৃত', 'স্বেচ্ছাসেবকের দাবি'])
      expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'এক্সপোর্ট' })).toBeEnabled();
    await expectNoAxeViolations(container);
  });

  it('reads the money by fund source of the program and year in the address, and keeps a new choice there', async () => {
    const user = userEvent.setup();
    refreshAs(FINANCE);
    const reads = serve();
    open(`/admin/finance?tab=fund_sources&programId=${PROGRAM}`);
    await screen.findByRole('table', { name: 'উৎস অনুযায়ী' });
    await waitFor(() =>
      expect(reads.at(-1)).toEqual({ list: 'fund-sources', query: `?programId=${PROGRAM}` }),
    );
    await user.click(screen.getByRole('combobox', { name: 'বছর' }));
    await user.click(await screen.findByRole('option', { name: '2020' }));
    await waitFor(() =>
      expect(reads.at(-1)).toEqual({
        list: 'fund-sources',
        query: `?programId=${PROGRAM}&year=2020`,
      }),
    );
    // no project of that year is reached whole
    expect(await screen.findByText('এই ফিল্টারে কিছু পাওয়া যায়নি।')).toBeInTheDocument();
  });

  it('shows an RPM the money of their areas without the export', async () => {
    refreshAs(RPM);
    serve();
    open();
    const table = await screen.findByRole('table', { name: 'বাজেট' });
    expect(await within(table).findByText('IFT 2026 · ইফতার')).toBeInTheDocument();
    // the money's export stays with its holders
    expect(screen.queryByRole('button', { name: 'এক্সপোর্ট' })).not.toBeInTheDocument();
  });

  it('is closed to the Media Team', async () => {
    refreshAs(MEDIA);
    serve();
    open();
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});
