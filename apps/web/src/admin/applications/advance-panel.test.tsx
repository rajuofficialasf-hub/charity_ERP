import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { AdvancePanel } from './AdvancePanel';
import type { OfficeApplication } from './applications-api';

// The advances of a tube well and the money that came back, on its review page. Test data only.
const RPM: Me = { ...ME, roles: ['rpm'] };
const PROJECT = '01900000-0000-7000-8000-0000000000e1';
const APP = '01900000-0000-7000-8000-0000000000e2';
const id = (n: number) => `01900000-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`;

const entry = (code: string, bn: string, en: string, sortOrder: number, system = false) => ({
  code,
  label: { bn, en },
  active: true,
  sortOrder,
  system,
  kind: null,
});
const METHODS = [entry('bkash', 'বিকাশ', 'bKash', 1), entry('cash', 'হাতে নগদ', 'Cash', 5, true)];

const ADVANCES = {
  items: [
    {
      id: id(1),
      paidOn: '2026-12-10',
      amount: '20000.00',
      methodCode: 'bkash',
      transactionId: 'TX101',
    },
  ],
  total: '20000.00',
  plannedCost: '25000.00',
  mayRecord: true,
  returns: {
    items: [
      {
        id: id(2),
        paidOn: '2026-12-14',
        amount: '3000.00',
        methodCode: 'cash',
        transactionId: null,
        recordedByName: 'নমুনা আরপিএম',
        cancelled: null,
      },
      {
        id: id(3),
        paidOn: '2026-12-12',
        amount: '1000.00',
        methodCode: 'bkash',
        transactionId: 'TX202',
        recordedByName: 'নমুনা আরপিএম',
        cancelled: {
          at: '2026-12-13T06:00:00Z',
          byName: 'নমুনা পিএম',
          reason: 'টাকা আসলে জমা পড়েনি',
        },
      },
    ],
    returned: '5000.00',
    received: '3000.00',
    outstanding: '2000.00',
    mayRecord: true,
    mayCancel: false,
  },
};

type Advances = typeof ADVANCES;
const application = (advances: unknown = ADVANCES) =>
  ({ id: APP, projectId: PROJECT, stagedWork: 'advance_voucher', advances }) as OfficeApplication;

/** The payments and cancels the panel sends; a refusal waits for the next payment. */
function serve() {
  const payments: { body: Record<string, string>; key: string | null }[] = [];
  const cancels: { id: string; body: unknown }[] = [];
  const refusals: { status: number; code: string; message: string }[] = [];
  server.use(
    http.get('*/api/v1/reference-lists/payment_method', () =>
      HttpResponse.json({ data: METHODS, meta: {} }),
    ),
    http.post(`*/api/v1/projects/${PROJECT}/payments`, async ({ request }) => {
      const body = (await request.json()) as Record<string, string>;
      payments.push({ body, key: request.headers.get('Idempotency-Key') });
      const refusal = refusals.shift();
      if (refusal)
        return HttpResponse.json(
          { error: { code: refusal.code, message: refusal.message } },
          { status: refusal.status },
        );
      return HttpResponse.json(
        {
          data: {
            id: id(40),
            type: body.type,
            projectId: PROJECT,
            applicationId: APP,
            expenseClaimId: null,
            reconciledAt: null,
            cancelled: null,
            amount: Number(body.amount).toFixed(2),
            paidOn: body.paidOn,
            methodCode: body.methodCode,
            transactionId: body.transactionId ?? null,
            recordedByName: 'নমুনা আরপিএম',
            createdAt: '2026-12-15T06:00:00Z',
          },
          meta: {},
        },
        { status: 201 },
      );
    }),
    http.post('*/api/v1/payments/:paymentId/cancel', async ({ request, params }) => {
      cancels.push({ id: String(params.paymentId), body: await request.json() });
      return HttpResponse.json({ data: { id: params.paymentId }, meta: {} });
    }),
  );
  return {
    payments,
    cancels,
    refuse: (status: number, code: string, message: string) =>
      refusals.push({ status, code, message }),
  };
}

const open = (advances: unknown = ADVANCES) => {
  const changed: string[] = [];
  const view = renderApp(
    <AdvancePanel
      application={application(advances)}
      onChanged={async (step) => {
        changed.push(step);
      }}
    />,
    'bn',
  );
  return { view, changed };
};

const card = async () =>
  (await screen.findByRole('heading', { level: 2, name: 'অগ্রিম ও ফেরত' })).closest('section')!;

beforeEach(() => {
  resetClientForTests();
  refreshAs(RPM);
});

describe('the advances of a tube well', () => {
  it('lists each advance with its total and the planned cost', async () => {
    serve();
    const { view } = open();
    const c = await card();
    const sent = within(c).getByRole('list', { name: 'পাঠানো অগ্রিম' });
    const [first] = within(sent).getAllByRole('listitem');
    expect(first).toHaveTextContent('10-12-2026');
    expect(first).toHaveTextContent('৳ 20,000');
    // the method's name comes with the admin's list
    await waitFor(() => expect(first).toHaveTextContent('বিকাশ'));
    expect(first).toHaveTextContent('TX101');
    expect(within(c).getByText('মোট অগ্রিম: ৳ 20,000')).toBeInTheDocument();
    expect(within(c).getByText('পরিকল্পিত খরচ: ৳ 25,000')).toBeInTheDocument();
    await expectNoAxeViolations(view.container);
  });

  it('offers no advance to a reader who may not record one', async () => {
    serve();
    open({ ...ADVANCES, mayRecord: false });
    const c = await card();
    expect(within(c).queryByRole('button', { name: 'অগ্রিম পাঠান' })).toBeNull();
  });

  it('says when no advance was sent yet', async () => {
    serve();
    open({ ...ADVANCES, items: [], total: '0.00' });
    const c = await card();
    expect(within(c).getByText('এখনো কোনো অগ্রিম পাঠানো হয়নি।')).toBeInTheDocument();
  });

  it('warns before an advance passes the planned cost, and still records it under one key', async () => {
    const user = userEvent.setup();
    const { payments, refuse } = serve();
    const { changed } = open();
    const c = await card();
    await user.click(within(c).getByRole('button', { name: 'অগ্রিম পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'অগ্রিম লিখুন' });
    const amount = within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ });
    expect(amount).not.toHaveAttribute('readonly');
    await user.type(amount, '4000');
    expect(within(dialog).queryByText(/পরিকল্পিত খরচের বেশি/)).toBeNull();
    await user.type(amount, '0');
    expect(
      within(dialog).getByText(
        'পরিকল্পিত খরচের বেশি অগ্রিম হচ্ছে: পরিকল্পিত ৳ 25,000, সব মিলিয়ে হবে ৳ 60,000। তবু লেখা যাবে।',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'বিকাশ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }), 'TX303');
    refuse(409, 'payment.transaction_id_exists', 'এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।');
    await user.click(within(dialog).getByRole('button', { name: 'অগ্রিম লিখুন' }));
    expect(
      await within(dialog).findByText('এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'অগ্রিম লিখুন' }));
    await waitFor(() => expect(changed).toEqual(['advance']));
    expect(payments).toHaveLength(2);
    expect(new Set(payments.map((p) => p.key)).size).toBe(1);
    expect(payments[1]!.body).toMatchObject({
      type: 'advance',
      applicationId: APP,
      amount: '40000',
      methodCode: 'bkash',
      transactionId: 'TX303',
    });
  });

  it('asks for an amount above zero', async () => {
    const user = userEvent.setup();
    const { payments } = serve();
    open();
    const c = await card();
    await user.click(within(c).getByRole('button', { name: 'অগ্রিম পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'অগ্রিম লিখুন' });
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'হাতে নগদ' }));
    await user.click(within(dialog).getByRole('button', { name: 'অগ্রিম লিখুন' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ })).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
    expect(payments).toEqual([]);
  });
});

describe('the money that came back', () => {
  it('shows what came back, who recorded it, and a cancelled record with why, still listed', async () => {
    serve();
    open();
    const c = await card();
    expect(within(c).getByText('ফেরত আসার কথা')).toBeInTheDocument();
    const figures = within(c).getByRole('list', { name: 'ফেরতের হিসাব' });
    expect(figures).toHaveTextContent('৳ 5,000');
    expect(figures).toHaveTextContent('৳ 3,000');
    expect(figures).toHaveTextContent('৳ 2,000');
    const records = within(c).getByRole('list', { name: 'ফেরত আসা টাকার রেকর্ড' });
    const [kept, cancelled] = within(records).getAllByRole('listitem');
    expect(kept).toHaveTextContent('লিখেছেন নমুনা আরপিএম');
    await waitFor(() => expect(kept).toHaveTextContent('হাতে নগদ'));
    expect(within(cancelled!).getByText('বাতিল')).toBeInTheDocument();
    expect(cancelled).toHaveTextContent(
      'নমুনা পিএম 13-12-2026-এ বাতিল করেছেন। কারণ: টাকা আসলে জমা পড়েনি',
    );
    // only a holder of the cancel may cancel a record
    expect(within(c).queryByRole('button', { name: /বাতিল করুন/ })).toBeNull();
  });

  it('records money that came back, refusing more than what is still out', async () => {
    const user = userEvent.setup();
    const { payments } = serve();
    const { changed } = open();
    const c = await card();
    await user.click(within(c).getByRole('button', { name: 'ফেরত লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'ফেরত আসা টাকা লিখুন' });
    expect(within(dialog).getByText('বাকি আছে ৳ 2,000। এর বেশি লেখা যাবে না।')).toBeInTheDocument();
    const amount = within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ });
    await user.type(amount, '2500');
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'হাতে নগদ' }));
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত লিখুন' }));
    expect(
      await within(dialog).findByText('বাকি ৳ 2,000-এর বেশি লেখা যাবে না।'),
    ).toBeInTheDocument();
    expect(payments).toEqual([]);
    await user.clear(amount);
    await user.type(amount, '2000');
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত লিখুন' }));
    await waitFor(() => expect(changed).toEqual(['return']));
    expect(payments[0]!.body).toMatchObject({
      type: 'advance_return',
      applicationId: APP,
      amount: '2000',
      methodCode: 'cash',
    });
    expect(payments[0]!.body).not.toHaveProperty('transactionId');
  });

  it('offers no record of returned money when nothing is out', async () => {
    serve();
    open({
      ...ADVANCES,
      returns: { ...ADVANCES.returns, outstanding: '0.00', mayRecord: false },
    } satisfies Advances);
    const c = await card();
    expect(within(c).queryByRole('button', { name: 'ফেরত লিখুন' })).toBeNull();
  });

  it('cancels a wrong record with its reason, for a holder of the cancel', async () => {
    const user = userEvent.setup();
    const { cancels } = serve();
    const { changed } = open({
      ...ADVANCES,
      returns: { ...ADVANCES.returns, mayCancel: true },
    } satisfies Advances);
    const c = await card();
    // a cancelled record is not cancelled again
    expect(within(c).getAllByRole('button', { name: /বাতিল করুন/ })).toHaveLength(1);
    await user.click(within(c).getByRole('button', { name: /বাতিল করুন/ }));
    const dialog = await screen.findByRole('alertdialog', {
      name: '৳ 3,000-এর রেকর্ড বাতিল করবেন?',
    });
    await user.type(
      within(dialog).getByRole('textbox', { name: /কেন বাতিল/ }),
      'ভুল অঙ্ক লেখা হয়েছিল',
    );
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল করুন' }));
    await waitFor(() => expect(changed).toEqual(['cancel']));
    expect(cancels).toEqual([{ id: id(2), body: { reason: 'ভুল অঙ্ক লেখা হয়েছিল' } }]);
  });
});

describe('another application', () => {
  it('shows no card without advances', async () => {
    serve();
    renderApp(
      <>
        <h2>নমুনা</h2>
        <AdvancePanel application={application(null)} onChanged={async () => {}} />
      </>,
      'bn',
    );
    await screen.findByRole('heading', { name: 'নমুনা' });
    expect(screen.queryByRole('heading', { name: 'অগ্রিম ও ফেরত' })).toBeNull();
  });
});
