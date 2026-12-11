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

const open = () =>
  renderApp(<Outlet context={{ project: PROJECT, etag: '"p1"' }} />, 'bn', {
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
