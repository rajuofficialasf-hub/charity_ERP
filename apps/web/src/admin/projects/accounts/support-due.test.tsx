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

// The families of a self-reliance session waiting for their support after the final exam, on the
// account tab, and the payment at the project's cost from there. Test data only.
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };
const FINANCE: Me = { ...ME, roles: ['finance_team'] };
const ID = '01900000-0000-7000-8000-0000000000d1';
const id = (n: number) => `01900000-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;

const BUCKETS = Object.fromEntries(
  [
    'allocated',
    'approved',
    'spent',
    'beneficiary_support',
    'advance',
    'actual_expense',
    'voucher_submitted',
    'voucher_verified',
    'returned',
    'expense_claimed',
    'expense_paid',
  ].map((b) => [b, '0']),
);
const ACCOUNT = {
  projectId: ID,
  planned: '500000',
  usedBucket: 'actual_expense',
  used: '0',
  remaining: '500000',
  exceededBy: '0.00',
  beneficiaryCost: {
    costPerBeneficiary: '25000',
    targetBeneficiaries: 20,
    approved: '0',
    spent: '0',
  },
  operationalExpenses: { claimed: '0', verified: '0', paid: '0' },
  buckets: BUCKETS,
  fund: null,
};
const DUE = {
  applicationId: id(1),
  appNo: 'APP-SR-0001',
  beneficiaryName: 'রহিমা খাতুন',
  passedOn: '2026-12-10',
  amount: '25000.00',
};
const SELF_RELIANCE = {
  id: ID,
  code: 'SR',
  year: 2026,
  name: { bn: 'স্বাবলম্বী', en: 'Self-reliance' },
  status: 'active',
  workflowKey: 'implementation_evidence',
};
const entry = (code: string, bn: string, en: string, sortOrder: number, system = false) => ({
  code,
  label: { bn, en },
  active: true,
  sortOrder,
  system,
  kind: null,
});
const METHODS = [entry('bkash', 'বিকাশ', 'bKash', 1), entry('cash', 'হাতে নগদ', 'Cash', 5, true)];

type Write = { body: Record<string, string>; key: string | null };

/** The account, the waiting families (until one is paid) and the payments the page sends. */
function serve(due: (typeof DUE)[] = [DUE]) {
  const writes: Write[] = [];
  const reads: string[] = [];
  let waiting = due;
  const refusals: { code: string; message: string }[] = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/account`, () =>
      HttpResponse.json({ data: ACCOUNT, meta: {} }),
    ),
    http.get(`*/api/v1/projects/${ID}/expense-claims`, () =>
      HttpResponse.json({ data: [], meta: { nextCursor: null } }),
    ),
    http.get(`*/api/v1/projects/${ID}/ledger`, () =>
      HttpResponse.json({ data: [], meta: { nextCursor: null } }),
    ),
    http.get(`*/api/v1/projects/${ID}/support-due`, () => {
      reads.push('support-due');
      return HttpResponse.json({ data: waiting, meta: { nextCursor: null } });
    }),
    http.get('*/api/v1/reference-lists/payment_method', () =>
      HttpResponse.json({ data: METHODS, meta: {} }),
    ),
    http.post(`*/api/v1/projects/${ID}/payments`, async ({ request }) => {
      const body = (await request.json()) as Record<string, string>;
      writes.push({ body, key: request.headers.get('Idempotency-Key') });
      const refusal = refusals.shift();
      if (refusal) return HttpResponse.json({ error: refusal }, { status: 409 });
      waiting = waiting.filter((d) => d.applicationId !== body.applicationId);
      return HttpResponse.json(
        {
          data: {
            id: id(30),
            projectId: ID,
            applicationId: body.applicationId,
            expenseClaimId: null,
            type: 'beneficiary_support',
            paidOn: body.paidOn,
            amount: body.amount,
            methodCode: body.methodCode,
            transactionId: body.transactionId ?? null,
            recordedByName: ME.displayName,
            reconciledAt: null,
            cancelled: null,
            createdAt: '2026-12-14T08:00:00.000Z',
          },
          meta: {},
        },
        { status: 201 },
      );
    }),
  );
  return {
    writes,
    reads,
    refuse: (code: string, message: string) => refusals.push({ code, message }),
  };
}

const open = (project: object = SELF_RELIANCE) =>
  renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${ID}/accounts`,
    children: [{ path: 'accounts', element: <AccountPage /> }],
  });

beforeEach(() => {
  resetClientForTests();
});

describe('the families waiting for their support', () => {
  it('lists each family with the day of the pass and the project’s cost, without accessibility violations', async () => {
    refreshAs(EXECUTIVE);
    serve();
    const { container } = open();
    const table = await screen.findByRole('table', { name: 'টাকার অপেক্ষায়' });
    const row = await within(table).findByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(row).getByText('৳ 25,000')).toBeInTheDocument();
    expect(within(row).getByText('10-12-2026')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('pays the project’s cost, which cannot be changed, under one key, and the family leaves the list', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes, refuse } = serve();
    open();
    const table = await screen.findByRole('table', { name: 'টাকার অপেক্ষায়' });
    const row = await within(table).findByRole('row', { name: /রহিমা খাতুন/ });
    await user.click(within(row).getByRole('button', { name: 'টাকা পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিশোধ লিখুন' });
    const amount = within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ });
    expect(amount).toHaveValue('25000.00');
    expect(amount).toHaveAttribute('readonly');
    expect(
      within(dialog).getByText('প্রকল্পের জনপ্রতি খরচই সহায়তা হিসেবে যায়; এটি বদলানো যায় না।'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'বিকাশ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }), 'TX901');

    // the server's refusal reads as it says it, and the retry keeps the key
    refuse(
      'payment.exam_not_passed',
      'উপকারভোগী সমাপনী পরীক্ষায় পাস করার পরই সহায়তার টাকা দেওয়া যায়।',
    );
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    expect(
      await within(dialog).findByText(
        'উপকারভোগী সমাপনী পরীক্ষায় পাস করার পরই সহায়তার টাকা দেওয়া যায়।',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));

    expect(await screen.findByText('সহায়তার টাকা লেখা হয়েছে।')).toBeInTheDocument();
    expect(writes).toHaveLength(2);
    expect(new Set(writes.map((w) => w.key)).size).toBe(1);
    expect(writes[1]!.body).toMatchObject({
      type: 'beneficiary_support',
      applicationId: DUE.applicationId,
      amount: '25000.00',
      methodCode: 'bkash',
      transactionId: 'TX901',
    });
    expect(await screen.findByText('এখন কেউ টাকার অপেক্ষায় নেই।')).toBeInTheDocument();
  });

  it('offers no payment while the project has no cost per beneficiary, and says why', async () => {
    refreshAs(EXECUTIVE);
    serve([{ ...DUE, amount: null as unknown as string }]);
    open();
    const table = await screen.findByRole('table', { name: 'টাকার অপেক্ষায়' });
    const row = await within(table).findByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(row).queryByRole('button', { name: 'টাকা পাঠান' })).toBeNull();
    expect(
      screen.getByText(
        'প্রকল্পে জনপ্রতি খরচ লেখা নেই, তাই টাকা পাঠানো যাচ্ছে না। প্রকল্পের সেটআপে জনপ্রতি খরচ লিখুন।',
      ),
    ).toBeInTheDocument();
  });

  it('is not on another kind of project, nor for the Finance Team, which only reads', async () => {
    refreshAs(EXECUTIVE);
    const first = serve();
    const view = open({ ...SELF_RELIANCE, workflowKey: 'distribution' });
    await screen.findByRole('heading', { name: 'বাজেট' });
    expect(screen.queryByRole('table', { name: 'টাকার অপেক্ষায়' })).toBeNull();
    expect(first.reads).toEqual([]);
    view.unmount();

    resetClientForTests();
    refreshAs(FINANCE);
    const second = serve();
    open();
    await screen.findByRole('heading', { name: 'বাজেট' });
    await waitFor(() => expect(screen.queryByRole('table', { name: 'লেজার' })).not.toBeNull());
    expect(screen.queryByRole('table', { name: 'টাকার অপেক্ষায়' })).toBeNull();
    expect(second.reads).toEqual([]);
  });
});
