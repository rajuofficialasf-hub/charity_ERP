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
import { DistributionPage } from './DistributionPage';

// The office's distribution tab: the stock account of the project and of each volunteer, the
// packages sent with their receipts, the dispatch with the courier office from the profile, the
// verification of a remaining figure and a row recorded for a volunteer. Test data only.
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PM: Me = { ...ME, roles: ['program_manager'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const id = (n: number) => `01900000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const KARIM = id(1);
const RAHIM = id(2);

const cells = (over: Record<string, number | boolean> = {}) => ({
  sent: 0,
  received: 0,
  distributed: 0,
  remaining: 0,
  damaged: 0,
  shortage: 0,
  difference: 0,
  balanced: true,
  ...over,
});
const STOCK = {
  total: cells({
    sent: 70,
    received: 68,
    distributed: 60,
    remaining: 6,
    difference: 2,
    balanced: false,
  }),
  volunteers: [
    {
      volunteerId: KARIM,
      volunteerName: 'করিম উদ্দিন',
      ...cells({
        sent: 50,
        received: 48,
        distributed: 40,
        remaining: 6,
        difference: 2,
        balanced: false,
      }),
      remainder: {
        quantity: 6,
        note: 'মসজিদের গুদামে রাখা',
        reportedAt: '2026-12-01T10:00:00Z',
        verifiedAt: null,
        verifiedByName: null,
        version: 'r7',
      },
    },
    {
      volunteerId: RAHIM,
      volunteerName: 'রহিম মিয়া',
      ...cells({ sent: 20, received: 20, distributed: 20 }),
      remainder: null,
    },
  ],
};
const DISPATCH = {
  id: id(10),
  projectId: ID,
  volunteerId: KARIM,
  volunteerName: 'করিম উদ্দিন',
  quantity: 50,
  dispatchedOn: '2026-11-25',
  courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'চাঁদপুর সদর' },
  note: null,
  recordedAt: '2026-11-25T05:00:00Z',
  receipt: null,
};
const PROJECT = {
  id: ID,
  code: 'WNT',
  year: 2026,
  name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
  workflowKey: 'distribution',
};

let writes: { path: string; body: unknown; headers: Record<string, string | null> }[];

function serve() {
  writes = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/stock`, () => HttpResponse.json({ data: STOCK, meta: {} })),
    http.get(`*/api/v1/projects/${ID}/dispatches`, () =>
      HttpResponse.json({ data: [DISPATCH], meta: { nextCursor: null } }),
    ),
    http.get(`*/api/v1/projects/${ID}/volunteers`, () =>
      HttpResponse.json({
        data: [
          { id: id(20), volunteerId: KARIM, displayName: 'করিম উদ্দিন', consentStatus: 'accepted' },
          { id: id(21), volunteerId: id(3), displayName: 'নতুন জন', consentStatus: 'pending' },
          { id: id(22), volunteerId: RAHIM, displayName: 'রহিম মিয়া', consentStatus: 'accepted' },
        ],
        meta: { nextCursor: null, prevCursor: null },
      }),
    ),
    http.get(`*/api/v1/volunteers/${KARIM}`, () =>
      HttpResponse.json({
        data: {
          id: KARIM,
          courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'চাঁদপুর সদর' },
        },
        meta: {},
      }),
    ),
    http.get(`*/api/v1/volunteers/${RAHIM}`, () =>
      HttpResponse.json({ data: { id: RAHIM, courierAddress: null }, meta: {} }),
    ),
    http.post(`*/api/v1/projects/${ID}/dispatches`, async ({ request }) => {
      const body = (await request.json()) as { quantity: number };
      writes.push({
        path: 'dispatch',
        body,
        headers: { key: request.headers.get('idempotency-key') },
      });
      return HttpResponse.json(
        { data: { ...DISPATCH, id: id(11), quantity: body.quantity }, meta: {} },
        { status: 201 },
      );
    }),
    http.post(`*/api/v1/projects/${ID}/stock/:volunteerId/verify`, async ({ request, params }) => {
      writes.push({
        path: `verify ${String(params.volunteerId)}`,
        body: await request.json(),
        headers: { ifMatch: request.headers.get('if-match') },
      });
      return HttpResponse.json({ data: STOCK.volunteers[0], meta: {} });
    }),
    http.get(`*/api/v1/projects/${ID}/applications`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      writes.push({
        path: 'waiting',
        body: Object.fromEntries(query),
        headers: {},
      });
      return HttpResponse.json({
        data: [
          {
            id: id(30),
            appNo: 'APP-2026-000031',
            beneficiaryName: 'আমেনা খাতুন',
            stage: 'package_received',
            outcome: null,
          },
          {
            id: id(31),
            appNo: 'APP-2026-000032',
            beneficiaryName: 'জমিলা বেগম',
            stage: 'distributed',
            outcome: 'distributed',
          },
        ],
        meta: { nextCursor: null, prevCursor: null },
      });
    }),
    http.get(`*/api/v1/projects/${ID}/components`, () =>
      HttpResponse.json({
        data: [
          {
            componentKey: 'dispatch_receive',
            settings: {
              package_items: [{ code: 'blanket', name: { bn: 'কম্বল', en: 'Blanket' } }],
            },
          },
        ],
        meta: {},
      }),
    ),
    http.put('*/api/v1/applications/:applicationId/distribution', async ({ request, params }) => {
      writes.push({
        path: `row ${String(params.applicationId)}`,
        body: await request.json(),
        headers: {},
      });
      return HttpResponse.json({ data: {}, meta: {} });
    }),
  );
}

const open = (status = 'active') =>
  renderApp(<Outlet context={{ project: { ...PROJECT, status }, etag: '"p1"' }} />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${ID}/distribution`,
    children: [{ path: 'distribution', element: <DistributionPage /> }],
  });
const stockTable = () => screen.findByRole('table', { name: 'স্বেচ্ছাসেবকদের মজুদের হিসাব' });

beforeEach(() => {
  resetClientForTests();
});

describe("the office's distribution tab", () => {
  it('shows the project account, each volunteer and the packages sent, without accessibility violations', async () => {
    refreshAs(RPM);
    serve();
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'প্রকল্পের মোট হিসাব' })).toBeInTheDocument();
    expect(await screen.findByText('70')).toBeInTheDocument();
    // the project's account and Karim's both miss two packages
    expect(screen.getAllByText('হিসাব মেলেনি · 2')).toHaveLength(2);
    const table = await stockTable();
    const karim = within(table).getByRole('row', { name: /করিম উদ্দিন/ });
    expect(within(karim).getByText('6 · যাচাই বাকি')).toBeInTheDocument();
    const rahim = within(table).getByRole('row', { name: /রহিম মিয়া/ });
    expect(within(rahim).getByText('এখনো জমা হয়নি')).toBeInTheDocument();
    expect(within(rahim).getByText('হিসাব মিলেছে')).toBeInTheDocument();
    const sent = await screen.findByRole('table', { name: 'পাঠানো মাল' });
    expect(within(sent).getByText('রিসিভের অপেক্ষায়')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('sends packages with the courier office of the profile, changed by the official', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ }));
    // only a volunteer who accepted the project's rules is offered
    expect(screen.queryByRole('option', { name: 'নতুন জন' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'করিম উদ্দিন' }));
    const address = await within(dialog).findByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    await waitFor(() => expect(address).toHaveValue('চাঁদপুর সদর'));
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ার অফিস/ })).toHaveValue(
      'সুন্দরবন কুরিয়ার',
    );
    await user.clear(address);
    await user.type(address, 'হাজীগঞ্জ বাজার');
    await user.type(within(dialog).getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }), '30');
    await user.click(within(dialog).getByRole('button', { name: 'পাঠান' }));
    await waitFor(() => expect(writes.filter((w) => w.path === 'dispatch')).toHaveLength(1));
    const [sent] = writes.filter((w) => w.path === 'dispatch');
    expect(sent!.body).toMatchObject({
      volunteerId: KARIM,
      quantity: 30,
      courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'হাজীগঞ্জ বাজার' },
    });
    expect(sent!.headers.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      await screen.findByText('করিম উদ্দিন-কে 30টি প্যাকেট পাঠানো হয়েছে।'),
    ).toBeInTheDocument();
  });

  it("never shows a volunteer's courier office for another volunteer chosen after them", async () => {
    refreshAs(RPM);
    serve();
    // the second volunteer's profile cannot be read
    server.use(
      http.get(`*/api/v1/volunteers/${RAHIM}`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'পাওয়া যায়নি' } },
          { status: 404 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'মাল পাঠান' }));
    const dialog = await screen.findByRole('dialog');
    const volunteer = await within(dialog).findByRole('combobox', { name: /স্বেচ্ছাসেবক/ });
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'করিম উদ্দিন' }));
    const address = await within(dialog).findByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ });
    await waitFor(() => expect(address).toHaveValue('চাঁদপুর সদর'));
    await user.click(volunteer);
    await user.click(screen.getByRole('option', { name: 'রহিম মিয়া' }));
    expect(
      await within(dialog).findByText(
        'স্বেচ্ছাসেবকের প্রোফাইলে কুরিয়ারের ঠিকানা নেই। ঠিকানা লিখুন।',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ })).toHaveValue('');
    expect(within(dialog).getByRole('textbox', { name: /কুরিয়ার অফিস/ })).toHaveValue('');
  });

  it('verifies a remaining figure as it was read', async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর অবশিষ্ট যাচাই করুন' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('6টি প্যাকেট অবশিষ্ট')).toBeInTheDocument();
    expect(within(dialog).getByText('সেগুলো যা করেছেন: মসজিদের গুদামে রাখা')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'যাচাই করুন' }));
    await waitFor(() =>
      expect(writes.filter((w) => w.path.startsWith('verify'))).toEqual([
        { path: `verify ${KARIM}`, body: {}, headers: { ifMatch: 'r7' } },
      ]),
    );
    expect(
      await screen.findByText('করিম উদ্দিন-এর অবশিষ্টের হিসাব যাচাই হয়েছে।'),
    ).toBeInTheDocument();
  });

  it("records a row for a volunteer's waiting application, without a photo", async () => {
    refreshAs(RPM);
    serve();
    const user = userEvent.setup();
    open();
    const table = await stockTable();
    await user.click(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('combobox', { name: /আবেদন/ }));
    // a package given whole waits for nothing
    expect(screen.queryByRole('option', { name: /জমিলা বেগম/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'APP-2026-000031 · আমেনা খাতুন' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ফলাফল/ }));
    // damaged goods need their photo, which only the volunteer's phone takes
    expect(screen.queryByRole('option', { name: 'নষ্ট বা হারানো' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'আসেননি' }));
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    // an absence needs its reason
    expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(0);
    await user.type(
      await within(dialog).findByRole('textbox', { name: /কারণ/ }),
      'বাড়িতে ছিলেন না',
    );
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }));
    await waitFor(() => expect(writes.filter((w) => w.path.startsWith('row'))).toHaveLength(1));
    const [row] = writes.filter((w) => w.path.startsWith('row'));
    expect(row!.path).toBe(`row ${id(30)}`);
    expect(row!.body).toMatchObject({
      outcome: 'absent',
      reason: 'বাড়িতে ছিলেন না',
      photoCount: 0,
    });
    expect(writes.find((w) => w.path === 'waiting')!.body).toMatchObject({
      status: 'implementation',
      ownerVolunteerId: KARIM,
    });
    expect(
      await screen.findByText('করিম উদ্দিন-এর আবেদনের বিতরণ লেখা হয়েছে।'),
    ).toBeInTheDocument();
  });

  it('shows a PM the accounts without the stock actions', async () => {
    refreshAs(PM);
    serve();
    open();
    const table = await stockTable();
    expect(await within(table).findByText('করিম উদ্দিন')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'মাল পাঠান' })).not.toBeInTheDocument();
    expect(
      within(table).queryByRole('button', { name: /অবশিষ্ট যাচাই করুন/ }),
    ).not.toBeInTheDocument();
  });

  it('sends no packages on a closing project but still verifies a figure', async () => {
    refreshAs(RPM);
    serve();
    open('closing');
    const table = await stockTable();
    expect(
      await within(table).findByRole('button', { name: 'করিম উদ্দিন-এর অবশিষ্ট যাচাই করুন' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'মাল পাঠান' })).not.toBeInTheDocument();
    expect(
      within(table).queryByRole('button', { name: 'করিম উদ্দিন-এর হয়ে বিতরণ লিখুন' }),
    ).not.toBeInTheDocument();
  });
});
