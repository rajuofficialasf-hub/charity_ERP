import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import type { OfficeClaimDetail } from '../../api/schemas';
import { ClaimReviewPage } from './ClaimReviewPage';

// The office's page of one expense claim: the decision (verified with an amount per item, sent
// back or rejected with a reason) and the payment of a verified claim, recorded once. Test data
// only.
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };
const FINANCE: Me = { ...ME, roles: ['finance_team'] };
const PROJECT = '01900000-0000-7000-8000-0000000000c1';
const CLAIM = '01900000-0000-7000-8000-0000000000d1';
const BANNER = '01900000-0000-7000-8000-0000000000e1';
const HIRE = '01900000-0000-7000-8000-0000000000e2';

const claim = (change: Partial<OfficeClaimDetail> = {}): OfficeClaimDetail => ({
  id: CLAIM,
  projectId: PROJECT,
  volunteerId: '01900000-0000-7000-8000-0000000000f1',
  volunteerName: 'করিম উদ্দিন',
  status: 'submitted',
  total: '800.00',
  verifiedTotal: null,
  items: [
    {
      id: HIRE,
      categoryCode: 'vehicle_hire',
      amount: '500.00',
      description: 'বাস ভাড়া, রসিদ দেয়নি',
      voucherFileId: null,
      verifiedAmount: null,
      verifiedReason: null,
    },
    {
      id: BANNER,
      categoryCode: 'banner',
      amount: '300.00',
      description: null,
      voucherFileId: null,
      verifiedAmount: null,
      verifiedReason: null,
    },
  ],
  submittedAt: '2026-12-04T06:00:00.000Z',
  returnedReason: null,
  rejectedReason: null,
  decidedAt: null,
  decidedByName: null,
  createdAt: '2026-12-03T06:00:00.000Z',
  version: '"c1"',
  claimant: { mobile: '01711000000', bank: null },
  payment: null,
  ...change,
});
const VERIFIED = claim({
  status: 'verified',
  verifiedTotal: '750.00',
  decidedAt: '2026-12-05T06:00:00.000Z',
  decidedByName: 'নাসির আহমেদ',
  items: claim().items.map((i) =>
    i.id === BANNER
      ? { ...i, verifiedAmount: '250.00', verifiedReason: 'ভাউচারে 250 টাকা' }
      : { ...i, verifiedAmount: i.amount },
  ),
  version: '"c2"',
});

const entry = (code: string, bn: string, en: string, sortOrder: number, system = false) => ({
  code,
  label: { bn, en },
  active: true,
  sortOrder,
  system,
  kind: null,
});
const CATEGORIES = [
  entry('vehicle_hire', 'গাড়ি ভাড়া', 'Vehicle hire', 2),
  entry('banner', 'ব্যানার', 'Banner', 5),
];
const METHODS = [
  entry('bkash', 'বিকাশ', 'bKash', 1),
  entry('nagad', 'নগদ', 'Nagad', 2),
  entry('cash', 'হাতে নগদ', 'Cash', 5, true),
];

type Write = { what: string; body: unknown; header: string | null };

/** The claim as the server holds it, the project's state, and what the page wrote, in order. */
function serve(start: OfficeClaimDetail, status = 'active') {
  const writes: Write[] = [];
  let current = start;
  const refusals: { code: string; message: string }[] = [];
  let decidedElsewhere = false;
  server.use(
    http.get(`*/api/v1/expense-claims/${CLAIM}`, () =>
      HttpResponse.json({ data: current, meta: {} }),
    ),
    http.get(`*/api/v1/projects/${PROJECT}`, () =>
      HttpResponse.json({
        data: { id: PROJECT, code: 'IFT', name: { bn: 'ইফতার', en: 'Iftar' }, status },
        meta: { etag: '"p1"' },
      }),
    ),
    http.get('*/api/v1/reference-lists/expense_category_default', () =>
      HttpResponse.json({ data: CATEGORIES, meta: {} }),
    ),
    http.get('*/api/v1/reference-lists/payment_method', () =>
      HttpResponse.json({ data: METHODS, meta: {} }),
    ),
    http.post(`*/api/v1/expense-claims/${CLAIM}/decision`, async ({ request }) => {
      const body = (await request.json()) as { decision: string };
      writes.push({ what: 'decision', body, header: request.headers.get('If-Match') });
      if (decidedElsewhere) {
        current = { ...current, status: 'rejected', version: '"c2"' };
        return HttpResponse.json(
          { error: { code: 'common.stale', message: 'stale' } },
          { status: 412 },
        );
      }
      current =
        body.decision === 'verify'
          ? VERIFIED
          : { ...current, status: body.decision === 'return' ? 'returned' : 'rejected' };
      return HttpResponse.json({ data: current, meta: {} });
    }),
    http.post(`*/api/v1/expense-claims/${CLAIM}/payment`, async ({ request }) => {
      const body = (await request.json()) as Record<string, string>;
      writes.push({ what: 'payment', body, header: request.headers.get('Idempotency-Key') });
      const refusal = refusals.shift();
      if (refusal) return HttpResponse.json({ error: refusal }, { status: 409 });
      const payment = {
        id: '01900000-0000-7000-8000-0000000000a9',
        projectId: PROJECT,
        applicationId: null,
        expenseClaimId: CLAIM,
        type: 'volunteer_reimbursement' as const,
        paidOn: body.paidOn!,
        amount: body.amount!,
        methodCode: body.methodCode!,
        transactionId: body.transactionId ?? null,
        recordedByName: ME.displayName,
        reconciledAt: null,
        cancelled: null,
        createdAt: '2026-12-05T08:00:00.000Z',
      };
      current = { ...current, status: 'paid', payment };
      return HttpResponse.json({ data: payment, meta: {} }, { status: 201 });
    }),
  );
  return {
    writes,
    refuse: (code: string, message: string) => refusals.push({ code, message }),
    /** Someone else rejects the claim before this page's decision arrives. */
    decideElsewhere: () => {
      decidedElsewhere = true;
    },
  };
}

const open = () =>
  renderApp(<ClaimReviewPage />, 'bn', {
    path: '/admin/expense-claims/:claimId',
    initialPath: `/admin/expense-claims/${CLAIM}`,
  });

beforeEach(() => {
  resetClientForTests();
});

describe("the office's page of an expense claim", () => {
  it('shows the claimant, the items and the decisions, without accessibility violations', async () => {
    refreshAs(EXECUTIVE);
    serve(claim());
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'খরচের দাবি · করিম উদ্দিন' })).toBeVisible();
    expect(screen.getByText('01711000000')).toBeInTheDocument();
    expect(screen.getByText('যাচাইয়ের অপেক্ষায়')).toBeInTheDocument();
    const items = screen.getByRole('list', { name: 'খরচের খাত' });
    expect(await within(items).findByText('গাড়ি ভাড়া')).toBeInTheDocument();
    expect(within(items).getByText('বাস ভাড়া, রসিদ দেয়নি')).toBeInTheDocument();
    expect(within(items).getAllByText('ভাউচার নেই')).toHaveLength(2);
    expect(screen.getByText('ব্যাংকের তথ্য দেওয়া নেই')).toBeInTheDocument();
    for (const name of ['যাচাই করুন', 'সংশোধনে ফেরত পাঠান', 'প্রত্যাখ্যান করুন'])
      expect(await screen.findByRole('button', { name })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'পরিশোধ লিখুন' })).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('closes the dialog and reads the claim again when someone else decided it meanwhile', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes, decideElsewhere } = serve(claim());
    open();
    await user.click(await screen.findByRole('button', { name: 'সংশোধনে ফেরত পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'সংশোধনের জন্য ফেরত' });
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'রসিদ লাগবে');
    decideElsewhere();
    await user.click(within(dialog).getByRole('button', { name: 'সংশোধনে ফেরত পাঠান' }));
    expect(
      await screen.findByText('এর মধ্যে দাবিটি বদলেছে। নতুন অবস্থা দেখে আবার চেষ্টা করুন।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'যাচাই করুন' })).not.toBeInTheDocument(),
    );
    expect(writes).toHaveLength(1);
  });

  it('verifies with an item lowered only with its reason, against the version read', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes } = serve(claim());
    const { container } = open();
    await user.click(await screen.findByRole('button', { name: 'যাচাই করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'দাবি যাচাই' });
    const banner = await within(dialog).findByRole('group', { name: 'ব্যানার · দাবি ৳ 300' });
    const allowed = within(banner).getByRole('textbox', { name: /মঞ্জুর অঙ্ক/ });
    await user.clear(allowed);
    await user.type(allowed, '250');
    expect(within(dialog).getByText('৳ 750')).toBeInTheDocument();
    await expectNoAxeViolations(container);

    // a lowered amount without its reason is not sent
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    expect(await within(dialog).findByText('অঙ্ক কমালে কারণ লিখুন।')).toBeInTheDocument();
    expect(writes).toEqual([]);

    await user.type(
      within(banner).getByRole('textbox', { name: /কম দেওয়ার কারণ/ }),
      'ভাউচারে 250 টাকা',
    );
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    expect(await screen.findByText('দাবিটি যাচাই হয়েছে।')).toBeInTheDocument();
    expect(writes).toEqual([
      {
        what: 'decision',
        header: '"c1"',
        body: {
          decision: 'verify',
          items: [
            { itemId: HIRE, verifiedAmount: '500.00' },
            { itemId: BANNER, verifiedAmount: '250', reason: 'ভাউচারে 250 টাকা' },
          ],
        },
      },
    ]);
    expect(await screen.findByText('যাচাই হয়েছে')).toBeInTheDocument();
    expect(screen.getByText('যাচাই: ৳ 250 · ভাউচারে 250 টাকা')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'পরিশোধ লিখুন' })).toBeEnabled();
  });

  it('sends a claim back with its reason', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes } = serve(claim());
    open();
    await user.click(await screen.findByRole('button', { name: 'সংশোধনে ফেরত পাঠান' }));
    const dialog = await screen.findByRole('dialog', { name: 'সংশোধনের জন্য ফেরত' });
    await user.click(within(dialog).getByRole('button', { name: 'সংশোধনে ফেরত পাঠান' }));
    expect(await within(dialog).findByText('একটি কারণ লিখুন।')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'ব্যানারের ভাউচার দিন');
    await user.click(within(dialog).getByRole('button', { name: 'সংশোধনে ফেরত পাঠান' }));
    expect(await screen.findByText('দাবিটি সংশোধনের জন্য ফেরত পাঠানো হয়েছে।')).toBeInTheDocument();
    expect(writes).toEqual([
      {
        what: 'decision',
        header: '"c1"',
        body: { decision: 'return', reason: 'ব্যানারের ভাউচার দিন' },
      },
    ]);
  });

  it('pays the verified total, which cannot be changed, once under one key', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes, refuse } = serve(VERIFIED);
    const { container } = open();
    await user.click(await screen.findByRole('button', { name: 'পরিশোধ লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিশোধ লিখুন' });
    const amount = within(dialog).getByRole('textbox', { name: /টাকার অঙ্ক/ });
    expect(amount).toHaveValue('750.00');
    expect(amount).toHaveAttribute('readonly');
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'বিকাশ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }), 'TX123');
    await expectNoAxeViolations(container);

    // the server's refusals read as it says them, and a retry keeps the key
    refuse('payment.transaction_id_exists', 'এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।');
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    expect(
      await within(dialog).findByText('এই ট্রানজেকশন আইডি আগেই ব্যবহার হয়েছে।'),
    ).toBeInTheDocument();
    refuse('payment.claim_already_paid', 'এই দাবির টাকা আগেই পরিশোধ হয়েছে।');
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    expect(
      await within(dialog).findByText('এই দাবির টাকা আগেই পরিশোধ হয়েছে।'),
    ).toBeInTheDocument();
    const field = within(dialog).getByRole('textbox', { name: /ট্রানজেকশন আইডি/ });
    await user.clear(field);
    await user.type(field, 'TX124');
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));

    expect(await screen.findByText('পরিশোধ লেখা হয়েছে।')).toBeInTheDocument();
    expect(writes).toHaveLength(3);
    const keys = new Set(writes.map((w) => w.header));
    expect(keys.size).toBe(1);
    expect([...keys][0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(writes[2]!.body).toMatchObject({
      amount: '750.00',
      methodCode: 'bkash',
      transactionId: 'TX124',
    });
    const paid = await screen.findByRole('heading', { name: 'পরিশোধ' });
    const card = paid.closest('section') as HTMLElement;
    expect(within(card).getByText('বিকাশ')).toBeInTheDocument();
    expect(within(card).getByText('TX124')).toBeInTheDocument();
    expect(screen.getByText('পরিশোধিত')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'পরিশোধ লিখুন' })).not.toBeInTheDocument();
  });

  it('asks a transaction id for every method but cash', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes } = serve(VERIFIED);
    open();
    await user.click(await screen.findByRole('button', { name: 'পরিশোধ লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিশোধ লিখুন' });
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'নগদ' }));
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    expect(
      await within(dialog).findByText('ট্রানজেকশন আইডি দিন; শুধু নগদ টাকায় পরিশোধে লাগে না।'),
    ).toBeInTheDocument();
    expect(writes).toEqual([]);

    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'হাতে নগদ' }));
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).not.toHaveProperty('transactionId');
  });

  it('sends no transaction id for cash, though one was typed under another method first', async () => {
    const user = userEvent.setup();
    refreshAs(EXECUTIVE);
    const { writes } = serve(VERIFIED);
    open();
    await user.click(await screen.findByRole('button', { name: 'পরিশোধ লিখুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'পরিশোধ লিখুন' });
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'বিকাশ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }), 'TX900');
    // cash takes no id: the field goes, and what was typed is not sent
    await user.click(within(dialog).getByRole('combobox', { name: /পদ্ধতি/ }));
    await user.click(await screen.findByRole('option', { name: 'হাতে নগদ' }));
    expect(within(dialog).queryByRole('textbox', { name: /ট্রানজেকশন আইডি/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'পরিশোধ লিখুন' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toMatchObject({ methodCode: 'cash' });
    expect(writes[0]!.body).not.toHaveProperty('transactionId');
  });

  it('offers only the rejection of a claim sent back, and only while the project is closing', async () => {
    refreshAs(EXECUTIVE);
    const returned = claim({ status: 'returned', returnedReason: 'ভাউচার অস্পষ্ট' });
    serve(returned, 'closing');
    const view = open();
    expect(await screen.findByRole('button', { name: 'প্রত্যাখ্যান করুন' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'যাচাই করুন' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'প্রকল্প বন্ধ হচ্ছে, তাই ফেরত পাঠানো দাবিটি এখন শুধু প্রত্যাখ্যান করা যায়।',
      ),
    ).toBeInTheDocument();
    view.unmount();

    resetClientForTests();
    refreshAs(EXECUTIVE);
    serve(returned, 'active');
    open();
    expect(await screen.findByText('ভাউচার অস্পষ্ট')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'প্রত্যাখ্যান করুন' })).not.toBeInTheDocument();
  });

  it('shows the Finance Team the claim without a decision or a payment to record', async () => {
    refreshAs(FINANCE);
    serve(VERIFIED);
    open();
    expect(await screen.findByRole('heading', { name: 'খরচের দাবি · করিম উদ্দিন' })).toBeVisible();
    expect(screen.getByText('যাচাই হয়েছে')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'পরিশোধ লিখুন' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'যাচাই করুন' })).not.toBeInTheDocument();
  });
});
