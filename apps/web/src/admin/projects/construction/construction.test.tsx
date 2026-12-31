import type { Me } from '@css/shared/auth';
import { isoDateInDhaka } from '@css/shared/format';
import { bn } from '@css/shared/i18n';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Outlet } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { componentsOf } from '../../../../test/msw/handlers';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { tabLabel, tabsFor } from '../frame/tabs';
import { ConstructionPage } from './ConstructionPage';

// The construction tab: the counts per stage, the approved houses with their two people and the
// missing one marked, the filters in the address, and the people given to several houses at once
// with the refused ones named. Test data only.
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PM: Me = { ...ME, roles: ['program_manager'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const id = (n: number) => `01900000-0000-7000-8000-0000000003${String(n).padStart(2, '0')}`;
const ROFIQ = id(50);
const SELIM = id(51);
const HALIMA = id(52);
const t = bn.construction;

const house = (n: number, name: string, over: object = {}) => ({
  id: id(n),
  appNo: `APP-2026-0001${n}`,
  beneficiaryName: name,
  districtName: { bn: 'চাঁদপুর', en: 'Chandpur' },
  unionName: { bn: 'বালিয়া', en: 'Balia' },
  status: 'approved',
  stage: null,
  paidVolunteer: null,
  daee: null,
  outcome: null,
  stuck: false,
  updatedOn: null,
  mayAssignWorkers: true,
  etag: `e${n}`,
  money: null,
  ...over,
});
const HOUSES = [
  house(1, 'আমেনা খাতুন'),
  house(2, 'জমিলা বেগম', { paidVolunteer: { userId: ROFIQ, name: 'রফিক হাসান' } }),
  house(3, 'করিম উদ্দিন', {
    status: 'implementation',
    stage: 'foundation',
    stuck: true,
    updatedOn: isoDateInDhaka(new Date(Date.now() - 3 * 86_400_000)),
    paidVolunteer: { userId: ROFIQ, name: 'রফিক হাসান' },
    daee: { userId: HALIMA, name: 'হালিমা আক্তার' },
  }),
];
const SUMMARY = {
  total: 3,
  notStarted: 2,
  ready: 0,
  completed: 0,
  notBuilt: 0,
  stages: [
    { key: 'foundation', label: { bn: 'ভিত্তি', en: 'Foundation' }, count: 1 },
    { key: 'final_photo', label: { bn: 'শেষ ছবি', en: 'Final photo' }, count: 0 },
  ],
  paidVolunteers: [{ userId: ROFIQ, name: 'রফিক হাসান' }],
};

let listed: Record<string, string>[];
let sent: {
  key: string | null;
  body: { houses: { clientUuid: string; applicationId: string; ifMatch: string }[] } & Record<
    string,
    unknown
  >;
}[];
let asked: string[];
let refuse: Record<string, string>;

beforeEach(() => {
  resetClientForTests();
  listed = [];
  sent = [];
  asked = [];
  refuse = {};
  server.use(
    http.get(`*/api/v1/projects/${ID}/houses/summary`, () =>
      HttpResponse.json({ data: SUMMARY, meta: {} }),
    ),
    http.get(`*/api/v1/projects/${ID}/houses`, ({ request }) => {
      listed.push(Object.fromEntries(new URL(request.url).searchParams));
      return HttpResponse.json({
        data: HOUSES,
        meta: { nextCursor: null, prevCursor: null, total: 3 },
      });
    }),
    http.get(`*/api/v1/projects/${ID}/house-worker-candidates`, ({ request }) => {
      asked = new URL(request.url).searchParams.getAll('houseId');
      return HttpResponse.json({
        data: {
          paidVolunteers: [
            { userId: ROFIQ, name: 'রফিক হাসান', activeCount: 2, fits: 2 },
            { userId: SELIM, name: 'সেলিম রেজা', activeCount: 0, fits: 0 },
          ],
          daees: [{ userId: HALIMA, name: 'হালিমা আক্তার', activeCount: 1, fits: 1 }],
        },
        meta: {},
      });
    }),
    http.put(`*/api/v1/projects/${ID}/house-workers`, async ({ request }) => {
      const body = (await request.json()) as (typeof sent)[number]['body'];
      sent.push({ key: request.headers.get('idempotency-key'), body });
      return HttpResponse.json({
        data: {
          results: body.houses.map((h) => {
            const code = refuse[h.applicationId] ?? null;
            return {
              clientUuid: h.clientUuid,
              result: code ? 'failed' : 'done',
              code,
              serverId: h.applicationId,
              status: 'approved',
              stage: null,
            };
          }),
        },
        meta: {},
      });
    }),
  );
});

const open = async (me: Me = RPM, search = '') => {
  refreshAs(me);
  const view = renderApp(<ConstructionPage />, 'bn', {
    path: '/admin/projects/:projectId/construction',
    initialPath: `/admin/projects/${ID}/construction${search}`,
  });
  await screen.findAllByText('আমেনা খাতুন');
  return view;
};

describe('the tabs of a session that builds houses', () => {
  it('has the construction tab where others have the distribution tab', () => {
    const keys = (workflow: 'construction' | 'distribution') =>
      tabsFor(RPM, { workflowKey: workflow, components: componentsOf(workflow) }).map(
        (tab) => tab.key,
      );
    expect(keys('construction')).toContain('construction');
    expect(keys('construction')).not.toContain('distribution');
    expect(keys('distribution')).toContain('distribution');
    expect(keys('distribution')).not.toContain('construction');
  });

  it('has the same tab, named for the tube wells, on a safe water session', () => {
    const wells = { workflowKey: 'advance_voucher' as const };
    const keys = tabsFor(RPM, wells).map((tab) => tab.key);
    expect(keys).toContain('construction');
    expect(keys).not.toContain('distribution');
    expect(tabLabel('construction', wells)).toBe('tube_well');
    expect(tabLabel('construction', { workflowKey: 'construction' })).toBe('construction');
    expect(tabLabel('accounts', wells)).toBe('accounts');
  });
});

describe('ConstructionPage', () => {
  it('shows the houses at each stage and each house with its people, the missing one marked', async () => {
    const { container } = await open();
    const counts = await screen.findByRole('list', { name: 'কোন ধাপে কতটি ঘর' });
    await waitFor(() => expect(within(counts).getByText('ভিত্তি')).toBeInTheDocument());
    const row = screen.getByRole('row', { name: /জমিলা বেগম/ });
    expect(within(row).getByText('রফিক হাসান')).toBeInTheDocument();
    expect(within(row).getByText(t.office.missing)).toBeInTheDocument();
    const atWork = screen.getByRole('row', { name: /করিম উদ্দিন/ });
    expect(within(atWork).getByText('ভিত্তি')).toBeInTheDocument();
    // a stuck house stands out, with how long nothing was written about it
    expect(within(atWork).getByText('আটকে আছে')).toBeInTheDocument();
    expect(within(atWork).getByText('3 দিন আগে আপডেট হয়েছে')).toBeInTheDocument();
    expect(within(row).queryByText(/আপডেট/)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('narrows the list to the houses of a stage from its count, and shows all again', async () => {
    const user = userEvent.setup();
    await open();
    const counts = await screen.findByRole('list', { name: 'কোন ধাপে কতটি ঘর' });
    const foundation = await within(counts).findByRole('button', { name: /ভিত্তি/ });
    expect(foundation).toHaveAttribute('aria-pressed', 'false');
    await user.click(foundation);
    await waitFor(() => expect(listed.at(-1)).toMatchObject({ stage: 'foundation' }));
    expect(within(counts).getByRole('button', { name: /ভিত্তি/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // the houses without their people are a stage of the filter too
    await user.click(within(counts).getByRole('button', { name: new RegExp('কর্মী ঠিক হয়নি') }));
    await waitFor(() => expect(listed.at(-1)).toMatchObject({ stage: 'not_started' }));
    // a second press shows every house again
    const lacking = () =>
      within(counts).getByRole('button', { name: new RegExp('কর্মী ঠিক হয়নি') });
    await waitFor(() => expect(lacking()).toHaveAttribute('aria-pressed', 'true'));
    await user.click(lacking());
    await waitFor(() => expect(lacking()).toHaveAttribute('aria-pressed', 'false'));
    expect(within(counts).getByRole('button', { name: /ভিত্তি/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // the finished houses are no filter of the list
    expect(
      within(counts).queryByRole('button', { name: new RegExp(t.office.counts.completed) }),
    ).toBeNull();
    expect(within(counts).getByText(t.office.counts.completed)).toBeInTheDocument();
  });

  it('tells a house that was not built apart, and counts it only when there is one', async () => {
    server.use(
      http.get(`*/api/v1/projects/${ID}/houses/summary`, () =>
        HttpResponse.json({ data: { ...SUMMARY, notBuilt: 1 }, meta: {} }),
      ),
      http.get(`*/api/v1/projects/${ID}/houses`, () =>
        HttpResponse.json({
          data: [HOUSES[0], house(4, 'রহিমা বেগম', { status: 'closed', outcome: 'not_built' })],
          meta: { nextCursor: null, prevCursor: null, total: 2 },
        }),
      ),
    );
    await open();
    const counts = await screen.findByRole('list', { name: 'কোন ধাপে কতটি ঘর' });
    expect(await within(counts).findByText('তৈরি হবে না')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /রহিমা বেগম/ });
    expect(within(row).getByText('তৈরি হবে না')).toBeInTheDocument();
  });

  it('reads the filters from the address', async () => {
    await open(RPM, `?stage=not_started&paidVolunteerUserId=${ROFIQ}`);
    expect(listed.at(-1)).toMatchObject({ stage: 'not_started', paidVolunteerUserId: ROFIQ });
  });

  it('gives two houses their people at once, and names the one refused', async () => {
    const user = userEvent.setup();
    refuse = { [id(2)]: 'house.worker_other_area' };
    await open();
    await user.click(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ }));
    await user.click(screen.getByRole('checkbox', { name: /জমিলা বেগম/ }));
    await user.click(screen.getByRole('button', { name: 'কর্মী ঠিক করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /রফিক হাসান/ }));
    expect(within(dialog).getByRole('radio', { name: /সেলিম রেজা/ })).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: /হালিমা আক্তার/ }));
    expect(asked.sort()).toEqual([id(1), id(2)]);
    await user.click(within(dialog).getByRole('button', { name: t.dialog.save }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.key).toBeTruthy();
    expect(sent[0]!.body).toMatchObject({ paidVolunteerUserId: ROFIQ, daeeUserId: HALIMA });
    expect(sent[0]!.body.houses.map((h) => [h.applicationId, h.ifMatch])).toEqual([
      [id(1), 'e1'],
      [id(2), 'e2'],
    ]);
    expect(
      await screen.findByText(new RegExp(bn.errors.house.worker_other_area)),
    ).toBeInTheDocument();
    // the refused house stays ticked for the next try
    expect(screen.getByRole('checkbox', { name: /জমিলা বেগম/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ })).not.toBeChecked();
  });

  it('unticks a house somebody changed in between, so the next try reads it afresh', async () => {
    const user = userEvent.setup();
    refuse = { [id(1)]: 'conflict.stale_version' };
    await open();
    await user.click(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ }));
    await user.click(screen.getByRole('button', { name: 'কর্মী ঠিক করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /রফিক হাসান/ }));
    await user.click(within(dialog).getByRole('button', { name: t.dialog.save }));
    expect(
      await screen.findByText(new RegExp(bn.errors.conflict.stale_version)),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ })).not.toBeChecked();
  });

  it('sends nothing until a person is chosen, and only the person chosen', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ }));
    await user.click(screen.getByRole('button', { name: 'কর্মী ঠিক করুন' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: t.dialog.save });
    await within(dialog).findByRole('radio', { name: /রফিক হাসান/ });
    expect(save).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: /রফিক হাসান/ }));
    await user.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).not.toHaveProperty('daeeUserId');
  });

  it('speaks of tube wells on a safe water session, with the paid volunteer as its one person', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*/api/v1/projects/${ID}/houses`, () =>
        HttpResponse.json({
          data: [
            HOUSES[0],
            house(5, 'নুরুল হক', { status: 'closed', outcome: 'not_installed', stage: 'verified' }),
          ],
          meta: { nextCursor: null, prevCursor: null, total: 2 },
        }),
      ),
      http.get(`*/api/v1/projects/${ID}/house-worker-candidates`, () =>
        HttpResponse.json({
          data: {
            paidVolunteers: [{ userId: ROFIQ, name: 'রফিক হাসান', activeCount: 1, fits: 1 }],
            daees: [],
          },
          meta: {},
        }),
      ),
      http.get(`*/api/v1/projects/${ID}/houses/summary`, () =>
        HttpResponse.json({ data: { ...SUMMARY, notBuilt: 1 }, meta: {} }),
      ),
    );
    refreshAs(RPM);
    const project = {
      id: ID,
      code: 'SW',
      year: 2026,
      name: { bn: 'নিরাপদ পানি', en: 'Safe water' },
      status: 'active',
      workflowKey: 'advance_voucher',
    };
    const { container } = renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
      path: '/admin/projects/:projectId',
      initialPath: `/admin/projects/${ID}/construction`,
      children: [{ path: 'construction', element: <ConstructionPage /> }],
    });
    const counts = await screen.findByRole('list', { name: 'কোন ধাপে কতটি কল' });
    expect(within(counts).getByText('অগ্রিম যায়নি')).toBeInTheDocument();
    expect(await within(counts).findByText('বসানো হয়নি')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'কলের তালিকা' });
    // a tube well takes no দায়ী, so there is no column for one
    expect(within(table).queryByRole('columnheader', { name: 'লোকাল দায়ী' })).toBeNull();
    const row = within(table).getByRole('row', { name: /নুরুল হক/ });
    expect(within(row).getByText('বসানো হয়নি')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /আমেনা খাতুন/ }));
    await user.click(screen.getByRole('button', { name: 'পেইড ভলান্টিয়ার ঠিক করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'কলের পেইড ভলান্টিয়ার ঠিক করুন' });
    await within(dialog).findByRole('radio', { name: /রফিক হাসান/ });
    expect(within(dialog).queryByText(bn.construction.dialog.no_daee)).toBeNull();
    expect(
      within(dialog).queryByRole('group', { name: bn.construction.dialog.local_daee }),
    ).toBeNull();
    await user.click(within(dialog).getByRole('radio', { name: /রফিক হাসান/ }));
    await user.click(within(dialog).getByRole('button', { name: t.dialog.save }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ paidVolunteerUserId: ROFIQ });
    expect(sent[0]!.body).not.toHaveProperty('daeeUserId');
    expect(
      await screen.findByText('1টি কলের পেইড ভলান্টিয়ার ঠিক করা হয়েছে।'),
    ).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('names a tube well that waits for its work, and narrows the list to the wells that wait', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*/api/v1/projects/${ID}/houses`, ({ request }) => {
        listed.push(Object.fromEntries(new URL(request.url).searchParams));
        return HttpResponse.json({
          data: [house(6, 'সালমা বেগম', { status: 'implementation', stage: 'fund_sent' })],
          meta: { nextCursor: null, prevCursor: null, total: 1 },
        });
      }),
      http.get(`*/api/v1/projects/${ID}/houses/summary`, () =>
        HttpResponse.json({ data: { ...SUMMARY, notStarted: 0, ready: 1 }, meta: {} }),
      ),
    );
    refreshAs(RPM);
    const project = {
      id: ID,
      code: 'SW',
      year: 2026,
      name: { bn: 'নিরাপদ পানি', en: 'Safe water' },
      status: 'active',
      workflowKey: 'advance_voucher',
    };
    renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
      path: '/admin/projects/:projectId',
      initialPath: `/admin/projects/${ID}/construction`,
      children: [{ path: 'construction', element: <ConstructionPage /> }],
    });
    const table = await screen.findByRole('table', { name: 'কলের তালিকা' });
    const row = await within(table).findByRole('row', { name: /সালমা বেগম/ });
    expect(within(row).getByText(t.office.counts.ready)).toBeInTheDocument();
    expect(within(row).queryByText('fund_sent')).toBeNull();
    const counts = await screen.findByRole('list', { name: 'কোন ধাপে কতটি কল' });
    await user.click(
      within(counts).getByRole('button', { name: new RegExp(t.office.counts.ready) }),
    );
    await waitFor(() => expect(listed.at(-1)).toMatchObject({ stage: 'fund_sent' }));
  });

  it("shows a tube well's money to a reader of the ledger, and no money columns without it", async () => {
    const wells = (money: object | null) =>
      server.use(
        http.get(`*/api/v1/projects/${ID}/houses`, () =>
          HttpResponse.json({
            data: [house(6, 'সালমা বেগম', { status: 'implementation', stage: 'fund_sent', money })],
            meta: { nextCursor: null, prevCursor: null, total: 1 },
          }),
        ),
      );
    const project = {
      id: ID,
      code: 'SW',
      year: 2026,
      name: { bn: 'নিরাপদ পানি', en: 'Safe water' },
      status: 'active',
      workflowKey: 'advance_voucher',
    };
    const show = () =>
      renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
        path: '/admin/projects/:projectId',
        initialPath: `/admin/projects/${ID}/construction`,
        children: [{ path: 'construction', element: <ConstructionPage /> }],
      });
    refreshAs(RPM);
    wells({ advances: '10000.00', vouchersVerified: '6500.00', outstanding: '3500.00' });
    const first = show();
    const table = await screen.findByRole('table', { name: 'কলের তালিকা' });
    const row = await within(table).findByRole('row', { name: /সালমা বেগম/ });
    for (const header of ['অগ্রিম', 'যাচাই করা ভাউচার', 'ফেরত বাকি'])
      expect(within(table).getByRole('columnheader', { name: header })).toBeInTheDocument();
    expect(within(row).getByText('৳ 10,000')).toBeInTheDocument();
    expect(within(row).getByText('৳ 6,500')).toBeInTheDocument();
    expect(within(row).getByText('৳ 3,500')).toBeInTheDocument();
    first.unmount();
    wells(null);
    show();
    const plain = await screen.findByRole('table', { name: 'কলের তালিকা' });
    await within(plain).findByRole('row', { name: /সালমা বেগম/ });
    expect(within(plain).queryByRole('columnheader', { name: 'অগ্রিম' })).toBeNull();
  });

  it('lets a Program Manager read the houses without choosing any', async () => {
    await open(PM);
    expect(screen.queryByRole('checkbox', { name: /আমেনা খাতুন/ })).not.toBeInTheDocument();
  });
});
