import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Outlet } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { AccountPage } from './AccountPage';

// The account tab of a session: the budget card, the beneficiaries' cost and the volunteers'
// operational expenses as two lines never added together, the buckets, the claims sent and the
// ledger rows. Test data only.
const PM: Me = { ...ME, roles: ['program_manager'] };
const PROCUREMENT: Me = { ...ME, roles: ['procurement_team'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const id = (n: number) => `01900000-0000-7000-8000-0000000003${String(n).padStart(2, '0')}`;

const BUCKETS = {
  allocated: '300000',
  approved: '120000',
  spent: '90000',
  beneficiary_support: '0',
  advance: '0',
  actual_expense: '0',
  voucher_submitted: '0',
  voucher_verified: '0',
  returned: '0',
  expense_claimed: '1450',
  expense_paid: '1000',
};
const ACCOUNT = {
  projectId: ID,
  planned: '300000',
  usedBucket: 'spent',
  used: '90000',
  remaining: '210000',
  exceededBy: '0.00',
  beneficiaryCost: {
    costPerBeneficiary: '1500',
    targetBeneficiaries: 200,
    approved: '120000',
    spent: '90000',
  },
  operationalExpenses: { claimed: '1450', verified: '1250', paid: '1000' },
  buckets: BUCKETS,
  fund: { id: id(1), source: 'sadaqah', label: null, amount: '300000' },
};
const CLAIM = {
  id: id(10),
  projectId: ID,
  volunteerId: id(11),
  volunteerName: 'করিম উদ্দিন',
  status: 'verified',
  total: '1000',
  verifiedTotal: '750',
  items: [],
  submittedAt: '2026-12-02T06:00:00Z',
  returnedReason: null,
  rejectedReason: null,
  decidedAt: '2026-12-03T06:00:00Z',
  decidedByName: 'নাসির আহমেদ',
  createdAt: '2026-12-01T06:00:00Z',
  version: 'c1',
};
const ROW = {
  id: id(20),
  applicationId: null,
  bucket: 'expense_paid',
  amount: '1000',
  referenceType: 'payment',
  referenceId: id(21),
  reversesId: null,
  note: null,
  createdAt: '2026-12-04T06:00:00Z',
  createdByName: 'নাসির আহমেদ',
};
const REVERSAL = {
  ...ROW,
  id: id(22),
  bucket: 'expense_claimed',
  amount: '-450',
  referenceType: 'expense_claim',
  reversesId: id(23),
  createdByName: null,
};
const PROJECT = {
  id: ID,
  code: 'IFT',
  year: 2026,
  name: { bn: 'ইফতার বিতরণ', en: 'Iftar distribution' },
  status: 'active',
};

let reads: string[];

function serve(account: unknown = ACCOUNT) {
  reads = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/account`, () => {
      reads.push('account');
      return HttpResponse.json({ data: account, meta: {} });
    }),
    http.get(`*/api/v1/projects/${ID}/expense-claims`, () => {
      reads.push('claims');
      return HttpResponse.json({ data: [CLAIM], meta: { nextCursor: null } });
    }),
    http.get(`*/api/v1/projects/${ID}/ledger`, ({ request }) => {
      reads.push('ledger');
      const cursor = new URL(request.url).searchParams.get('cursor');
      return HttpResponse.json(
        cursor
          ? { data: [REVERSAL], meta: { nextCursor: null } }
          : { data: [ROW], meta: { nextCursor: 'next' } },
      );
    }),
  );
}

const open = (project: object = PROJECT) =>
  renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${ID}/accounts`,
    children: [{ path: 'accounts', element: <AccountPage /> }],
  });

/** The card a heading names. */
async function section(name: string) {
  const heading = await screen.findByRole('heading', { name });
  return heading.closest('section') as HTMLElement;
}

beforeEach(() => {
  resetClientForTests();
});

describe('the account tab of a session', () => {
  it('shows the budget, the two kinds of cost, the buckets, the claims and the ledger, without accessibility violations', async () => {
    refreshAs(PM);
    serve();
    const { container } = open();
    const budget = await section('বাজেট');
    expect(within(budget).getByText('পরিকল্পিত')).toBeInTheDocument();
    expect(within(budget).getByText('৳ 3,00,000')).toBeInTheDocument();
    expect(within(budget).getByText('ব্যবহৃত')).toBeInTheDocument();
    expect(within(budget).getByText('৳ 90,000')).toBeInTheDocument();
    expect(within(budget).getByText('অবশিষ্ট')).toBeInTheDocument();
    expect(within(budget).getByText('৳ 2,10,000')).toBeInTheDocument();
    expect(within(budget).getByText('সাদাকাহ')).toBeInTheDocument();

    const buckets = await screen.findByRole('table', { name: 'খাতের হিসাব' });
    const claimed = within(buckets).getByRole('row', { name: /স্বেচ্ছাসেবকের দাবি/ });
    expect(within(claimed).getByText('৳ 1,450')).toBeInTheDocument();

    const claims = await screen.findByRole('table', { name: 'খরচের দাবি' });
    const karim = within(claims).getByRole('row', { name: /করিম উদ্দিন/ });
    expect(within(karim).getByText('যাচাই হয়েছে')).toBeInTheDocument();
    expect(within(karim).getByText('৳ 750')).toBeInTheDocument();

    const ledger = await screen.findByRole('table', { name: 'লেজার' });
    expect(within(ledger).getByText('স্বেচ্ছাসেবককে পরিশোধ')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('keeps the beneficiaries’ cost and the volunteers’ operational expenses apart, with no total of both', async () => {
    refreshAs(PM);
    serve();
    open();
    const beneficiaries = await section('উপকারভোগীর খরচ');
    expect(within(beneficiaries).getByText('৳ 1,500')).toBeInTheDocument();
    expect(within(beneficiaries).getByText('৳ 1,20,000')).toBeInTheDocument();
    const operational = await section('স্বেচ্ছাসেবকের পরিচালন খরচ');
    expect(within(operational).getByText('৳ 1,450')).toBeInTheDocument();
    expect(within(operational).getByText('৳ 1,250')).toBeInTheDocument();
    expect(within(operational).getByText('৳ 1,000')).toBeInTheDocument();
    expect(
      within(operational).getByText('এই খরচ উপকারভোগীর খরচের সঙ্গে যোগ হয় না।'),
    ).toBeInTheDocument();
    // neither section holds the other's figures, and no figure adds them: 90,000 + 1,450
    expect(within(beneficiaries).queryByText('৳ 1,450')).not.toBeInTheDocument();
    expect(within(operational).queryByText('৳ 90,000')).not.toBeInTheDocument();
    expect(screen.queryByText('৳ 91,450')).not.toBeInTheDocument();
  });

  it('reads the earlier ledger rows on request and marks a reversal', async () => {
    refreshAs(PM);
    serve();
    const user = userEvent.setup();
    open();
    const ledger = await screen.findByRole('table', { name: 'লেজার' });
    await user.click(await screen.findByRole('button', { name: 'লেজারের আরও সারি দেখুন' }));
    const reversal = await within(ledger).findByRole('row', { name: /স্বেচ্ছাসেবকের দাবি/ });
    expect(within(reversal).getByText('−৳ 450')).toBeInTheDocument();
    expect(within(reversal).getByText('আগের সারি বাতিল')).toBeInTheDocument();
  });

  it('says when the account or a list cannot be read, and reads it again on request', async () => {
    refreshAs(PM);
    serve();
    let failing = true;
    server.use(
      http.get(`*/api/v1/projects/${ID}/account`, () => {
        reads.push('account');
        return failing
          ? HttpResponse.json({ error: { code: 'server.error' } }, { status: 500 })
          : HttpResponse.json({ data: ACCOUNT, meta: {} });
      }),
      http.get(`*/api/v1/projects/${ID}/ledger`, () =>
        HttpResponse.json({ error: { code: 'server.error' } }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    open();
    // a server error is asked again before it shows; the ledger's failure has its own retry
    await waitFor(
      () => expect(screen.getAllByRole('button', { name: 'আবার চেষ্টা করুন' })).toHaveLength(2),
      { timeout: 10_000 },
    );
    const budget = await section('বাজেট');
    failing = false;
    await user.click(within(budget).getByRole('button', { name: 'আবার চেষ্টা করুন' }));
    expect(await within(await section('বাজেট')).findByText('৳ 3,00,000')).toBeInTheDocument();
    expect(reads.filter((r) => r === 'account').length).toBeGreaterThan(1);
  }, 15_000);

  it('says when the budget is not set', async () => {
    refreshAs(PM);
    serve({ ...ACCOUNT, planned: null, fund: null });
    open();
    const budget = await section('বাজেট');
    expect(within(budget).getByText('বাজেট ঠিক করা হয়নি')).toBeInTheDocument();
  });

  it('marks a budget the approvals passed, with the amount, and nothing within it', async () => {
    refreshAs(PM);
    serve({ ...ACCOUNT, exceededBy: '24000.00' });
    const view = open();
    const budget = await section('বাজেট');
    expect(within(budget).getByText('বাজেট ছাড়িয়েছে · ৳ 24,000')).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
    view.unmount();
    serve();
    open();
    const within_ = await section('বাজেট');
    await within(within_).findByText('৳ 90,000');
    expect(within(within_).queryByText(/বাজেট ছাড়িয়েছে/)).toBeNull();
  });

  it('shows a role without the budget nothing and reads nothing', async () => {
    refreshAs(PROCUREMENT);
    serve();
    open();
    expect(await screen.findByText('এই পাতায় আপনার প্রবেশাধিকার নেই।')).toBeInTheDocument();
    expect(reads).toEqual([]);
  });
});

describe('the money paid ahead of a safe water session', () => {
  const PAID_AHEAD = {
    advances: '120000.00',
    vouchersSubmitted: '30000.00',
    vouchersVerified: '90000.00',
    actualExpense: '45000.00',
    returned: '15000.00',
    received: '5000.00',
    outstanding: '10000.00',
    applicationsOutstanding: 1,
  };
  const WELL = {
    applicationId: id(30),
    appNo: 'APP-2026-000301',
    status: 'completed',
    outcome: 'installed',
    advances: '60000.00',
    vouchersSubmitted: '0.00',
    vouchersVerified: '45000.00',
    actualExpense: '45000.00',
    returned: '15000.00',
    received: '5000.00',
    outstanding: '10000.00',
  };
  const AT_WORK = {
    ...WELL,
    applicationId: id(31),
    appNo: 'APP-2026-000302',
    status: 'implementation',
    outcome: null,
    vouchersVerified: '45000.00',
    actualExpense: '0.00',
    returned: '0.00',
    received: '0.00',
    outstanding: '0.00',
  };
  const serveWells = () => {
    const sent: { body: unknown; key: string | null }[] = [];
    serve({ ...ACCOUNT, paidAhead: PAID_AHEAD });
    server.use(
      http.get(`*/api/v1/projects/${ID}/account/applications`, () =>
        HttpResponse.json({ data: [WELL, AT_WORK], meta: { nextCursor: null } }),
      ),
      http.get('*/api/v1/reference-lists/payment_method', () =>
        HttpResponse.json({
          data: [
            {
              code: 'cash',
              label: { bn: 'হাতে নগদ', en: 'Cash' },
              active: true,
              sortOrder: 1,
              system: true,
              kind: null,
            },
          ],
          meta: {},
        }),
      ),
      http.post(`*/api/v1/projects/${ID}/payments`, async ({ request }) => {
        const body = (await request.json()) as Record<string, string>;
        sent.push({ body, key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(
          {
            data: {
              id: id(40),
              type: body.type,
              projectId: ID,
              applicationId: body.applicationId,
              expenseClaimId: null,
              reconciledAt: null,
              cancelled: null,
              amount: Number(body.amount).toFixed(2),
              paidOn: body.paidOn,
              methodCode: body.methodCode,
              transactionId: null,
              recordedByName: 'নমুনা আরপিএম',
              createdAt: '2026-12-20T06:00:00Z',
            },
            meta: {},
          },
          { status: 201 },
        );
      }),
    );
    return sent;
  };

  it('counts the actual expense as the money used on a safe water session, never the advance', async () => {
    refreshAs(PM);
    serveWells();
    server.use(
      http.get(`*/api/v1/projects/${ID}/account`, () =>
        HttpResponse.json({
          data: {
            ...ACCOUNT,
            usedBucket: 'actual_expense',
            used: '45000.00',
            remaining: '255000.00',
            beneficiaryCost: { ...ACCOUNT.beneficiaryCost, spent: '0.00' },
            buckets: { ...BUCKETS, spent: '0', advance: '120000', actual_expense: '45000' },
            paidAhead: PAID_AHEAD,
          },
          meta: {},
        }),
      ),
    );
    open({ ...PROJECT, workflowKey: 'advance_voucher' });
    const card = await section('উপকারভোগীর খরচ');
    expect(
      within(card).getByText('প্রকৃত খরচ', { selector: 'dt' }).parentElement!,
    ).toHaveTextContent('প্রকৃত খরচ৳ 45,000');
    expect(within(card).queryByText('বিতরণে খরচ')).toBeNull();
  });

  it('names the cost of a completed house as spent on construction', async () => {
    refreshAs(PM);
    serve();
    open({ ...PROJECT, workflowKey: 'construction' });
    const card = await section('উপকারভোগীর খরচ');
    expect(within(card).getByText('নির্মাণে খরচ', { selector: 'dt' })).toBeInTheDocument();
    expect(within(card).queryByText('বিতরণে খরচ')).toBeNull();
  });

  it('counts a tree planting session in saplings', async () => {
    refreshAs(PM);
    serve();
    open({ ...PROJECT, workflowKey: 'open_application_visit' });
    const card = await section('উপকারভোগীর খরচ');
    expect(within(card).getByText('চারাপ্রতি খরচ', { selector: 'dt' })).toBeInTheDocument();
    expect(within(card).getByText('লক্ষ্য (চারা)', { selector: 'dt' })).toBeInTheDocument();
    expect(within(card).queryByText('জনপ্রতি খরচ')).toBeNull();
    expect(within(card).queryByText('লক্ষ্য (জন)')).toBeNull();
  });

  it('shows what was paid ahead across the session and per tube well, with what is still out', async () => {
    refreshAs(PM);
    serveWells();
    const { container } = open();
    const card = await section('অগ্রিম ও ফেরত');
    // the totals of the session, each beside its name
    const totals = within(card).getByText('মোট অগ্রিম', { selector: 'dt' }).parentElement!;
    expect(totals).toHaveTextContent('মোট অগ্রিম৳ 1,20,000');
    expect(
      within(card).getByText('এখনো আসেনি', { selector: 'dt' }).parentElement!,
    ).toHaveTextContent('এখনো আসেনি৳ 10,000');
    expect(within(card).getByText('1টি কলের ফেরতের টাকা এখনো আসেনি।')).toBeInTheDocument();
    const table = await within(card).findByRole('table', { name: 'কল অনুযায়ী' });
    const done = await within(table).findByRole('row', { name: /APP-2026-000301/ });
    expect(within(done).getByRole('link', { name: 'APP-2026-000301' })).toHaveAttribute(
      'href',
      `/admin/applications/${id(30)}`,
    );
    expect(within(done).getByText('৳ 10,000')).toBeInTheDocument();
    // money comes back only where some is still out
    expect(within(done).getByRole('button', { name: 'ফেরত লিখুন' })).toBeInTheDocument();
    const working = within(table).getByRole('row', { name: /APP-2026-000302/ });
    expect(within(working).queryByRole('button', { name: 'ফেরত লিখুন' })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('records money that came back, refusing more than is still out', async () => {
    refreshAs(PM);
    const sent = serveWells();
    const user = userEvent.setup();
    open();
    const table = await screen.findByRole('table', { name: 'কল অনুযায়ী' });
    await user.click(
      within(await within(table).findByRole('row', { name: /APP-2026-000301/ })).getByRole(
        'button',
        { name: 'ফেরত লিখুন' },
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'ফেরত আসা টাকা লিখুন' });
    expect(
      within(dialog).getByText('বাকি আছে ৳ 10,000। এর বেশি লেখা যাবে না।'),
    ).toBeInTheDocument();
    const amount = within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ });
    await user.type(amount, '12000');
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'হাতে নগদ' }));
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত লিখুন' }));
    expect(
      await within(dialog).findByText('বাকি ৳ 10,000-এর বেশি লেখা যাবে না।'),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.clear(amount);
    await user.type(amount, '10000');
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত লিখুন' }));
    expect(await screen.findByText('ফেরত আসা টাকা লেখা হয়েছে।')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({
      type: 'advance_return',
      applicationId: id(30),
      amount: '10000',
      methodCode: 'cash',
    });
    expect(sent[0]!.key).toBeTruthy();
  });

  it('shows the Finance Team the money and offers it no record', async () => {
    refreshAs({ ...ME, roles: ['finance_team'] });
    serveWells();
    open();
    const table = await screen.findByRole('table', { name: 'কল অনুযায়ী' });
    expect(await within(table).findByRole('row', { name: /APP-2026-000301/ })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'ফেরত লিখুন' })).toBeNull();
  });

  it('shows nothing of it on a session that sends no advances', async () => {
    refreshAs(PM);
    serve();
    open();
    await section('বাজেট');
    expect(screen.queryByRole('heading', { name: 'অগ্রিম ও ফেরত' })).toBeNull();
  });
});
