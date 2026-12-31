import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { stubScreen } from '../../../../test/match-media';
import { componentsOf } from '../../../../test/msw/handlers';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { ComingSoonPage } from './ComingSoonPage';
import { ProjectFrame } from './ProjectFrame';

// The frame of a session's pages: the header with the cover, the name, the state, the facts and
// the actions, and the tabs that stay on top of every page of the session. Test data only.
const PM: Me = { ...ME, roles: ['program_manager'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PROCUREMENT: Me = { ...ME, roles: ['procurement_team'] };
const ID = '01900000-0000-7000-8000-0000000000c1';
const SERIES = '01900000-0000-7000-8000-0000000000d1';
const PROGRAM = '01900000-0000-7000-8000-0000000000b1';

/** The account a close reads, within its budget unless told how far it passed it. */
const account = (exceededBy = '0.00') =>
  http.get(`*/api/v1/projects/${ID}/account`, () =>
    HttpResponse.json({
      data: {
        projectId: ID,
        planned: '150000.00',
        usedBucket: 'spent',
        used: '0.00',
        remaining: '150000.00',
        remainingAfterApproved: '0.00',
        exceededBy,
        beneficiaryCost: {
          costPerBeneficiary: '1500.00',
          targetBeneficiaries: 100,
          approved: '0.00',
          spent: '0.00',
        },
        operationalExpenses: { claimed: '0.00', verified: '0.00', paid: '0.00' },
        buckets: {},
        fund: null,
      },
      meta: {},
    }),
  );

function serve(
  status: string,
  workflowKey = 'distribution',
  closingReason?: string,
  components: string[] = componentsOf(workflowKey),
) {
  server.use(
    account(),
    http.get(`*/api/v1/projects/${ID}`, () =>
      HttpResponse.json({
        data: {
          id: ID,
          code: 'WNT',
          year: 2026,
          name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
          status,
          workflowKey,
          components,
          applyFrom: '2026-11-01',
          applyTo: '2026-12-31',
          perVolunteerLimit: 50,
          dawahEnabled: false,
          programId: PROGRAM,
          seriesId: SERIES,
          periodFrom: '2026-06',
          periodTo: '2027-07',
          sessionLabel: '2026-27',
          description: 'সেশনের নিজের বিবরণ',
          targetBeneficiaries: 100,
          budgetPlanned: '100000.00',
          ...(closingReason ? { closingReason } : {}),
        },
        meta: { etag: '"p1"' },
      }),
    ),
    http.get(`*/api/v1/project-series/${SERIES}`, () =>
      HttpResponse.json({
        data: {
          id: SERIES,
          programId: PROGRAM,
          code: 'WNT',
          name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
          description: { bn: 'শীতে অসহায় মানুষের পাশে', en: 'Beside people in need in winter' },
          coverFileId: null,
          sessionCount: 1,
          beneficiaries: 0,
          current: null,
          canCreate: true,
          program: { id: PROGRAM, name: { bn: 'হিউম্যানিটেরিয়ান প্রোগ্রাম', en: 'Humanitarian' } },
          sessions: [],
        },
        meta: {},
      }),
    ),
    http.get(`*/api/v1/projects/${ID}/summary`, () =>
      HttpResponse.json({
        data: {
          applications: 0,
          approved: 0,
          waiting: 0,
          waitlisted: 0,
          volunteers: 0,
          districts: 0,
          target: null,
          daysLeft: null,
        },
        meta: {},
      }),
    ),
    http.get('*/api/v1/program-cards', () => HttpResponse.json({ data: [], meta: {} })),
  );
}

const open = (at = `/admin/projects/${ID}`) =>
  renderApp(<ProjectFrame />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: at,
    children: [
      { index: true, element: <p>the summary</p> },
      { path: 'applications', element: <p>the applications</p> },
      { path: 'setup', element: <p>the setup</p> },
      { path: 'forms', element: <p>the forms</p> },
      { path: 'reports', element: <ComingSoonPage tab="reports" /> },
    ],
  });

const TABS = [
  'সারসংক্ষেপ',
  'সেটআপ',
  'স্বেচ্ছাসেবক',
  'আবেদন',
  'বিতরণ',
  'হিসাব',
  'রিপোর্ট',
  'কার্যক্রম',
];

async function tabNames() {
  const nav = await screen.findByRole('navigation', { name: 'প্রকল্পের অংশ' });
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

beforeEach(() => {
  resetClientForTests();
});

describe('the frame of a session', () => {
  it('heads the page with the name, the state, the facts and the description, without accessibility violations', async () => {
    refreshAs(PM);
    serve('active');
    const { container } = open();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ' }),
    ).toBeInTheDocument();
    expect(screen.getByText('সক্রিয়')).toBeInTheDocument();
    // in the header's facts and in the trail
    expect(screen.getAllByText('সেশন 2026-27').length).toBeGreaterThan(0);
    expect(screen.getByText('WNT')).toBeInTheDocument();
    // the program in the facts and as a link of the trail
    expect((await screen.findAllByText('হিউম্যানিটেরিয়ান প্রোগ্রাম')).length).toBeGreaterThan(1);
    expect(await screen.findByText('শীতে অসহায় মানুষের পাশে')).toBeInTheDocument();
    expect(await tabNames()).toEqual(TABS);
    expect(screen.getByRole('link', { name: 'সারসংক্ষেপ' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'আবেদন' })).toHaveAttribute(
      'href',
      `/admin/projects/${ID}/applications`,
    );
    expect(screen.getByRole('link', { name: 'সম্পাদনা' })).toHaveAttribute(
      'href',
      `/admin/projects/${ID}/setup`,
    );
    expect(screen.getByText('the summary')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it.each([
    ['draft', 'সক্রিয় করুন', ['বাতিল করুন']],
    ['active', 'বন্ধ শুরু করুন', ['সময়সীমা বাড়ান']],
    ['closing', 'প্রকল্প বন্ধ করুন', ['আবার খুলুন']],
    ['closed', 'আবার খুলুন', []],
  ])(
    'gives a %s session one main move and puts the others in the menu',
    async (status, main, others) => {
      refreshAs(PM);
      serve(status);
      const user = userEvent.setup();
      open();
      const actions = await screen.findByRole('region', { name: 'প্রকল্পের কাজ' });
      expect(await within(actions).findByRole('button', { name: main })).toBeInTheDocument();
      await user.click(within(actions).getByRole('button', { name: 'আরও কাজ' }));
      const menu = await screen.findByRole('menu');
      const items = within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent);
      expect(items).toEqual([...others, 'টেমপ্লেট হিসেবে সংরক্ষণ']);
    },
  );

  it('asks for a reason before a move from the menu and sends it with the version', async () => {
    refreshAs(PM);
    serve('active');
    const moves: { action: string; body: unknown; ifMatch: string | null }[] = [];
    server.use(
      http.post(`*/api/v1/projects/${ID}/:action`, async ({ request, params }) => {
        moves.push({
          action: String(params.action),
          body: await request.json(),
          ifMatch: request.headers.get('if-match'),
        });
        return HttpResponse.json({ data: {}, meta: {} });
      }),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'বন্ধ শুরু করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'বন্ধ শুরু করুন' }));
    await waitFor(() =>
      expect(moves).toEqual([
        { action: 'start-closing', body: { reason: 'কাজ শেষ' }, ifMatch: '"p1"' },
      ]),
    );
  });

  it('asks the reason for an unbalanced stock account when the close is refused, and sends it', async () => {
    refreshAs(PM);
    serve('closing');
    const moves: unknown[] = [];
    server.use(
      http.post(`*/api/v1/projects/${ID}/close`, async ({ request }) => {
        const body = (await request.json()) as { stockDifferenceReason?: string };
        moves.push(body);
        if (!body.stockDifferenceReason)
          return HttpResponse.json(
            {
              error: {
                code: 'stock.unbalanced',
                message: 'মালের হিসাব মেলেনি: 3টি প্যাকেটের হিসাব নেই।',
                requestId: 'req_x',
                params: { difference: '3' },
              },
            },
            { status: 409 },
          );
        return HttpResponse.json({ data: {}, meta: {} });
      }),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    expect(await within(dialog).findByText(/মালের হিসাব মেলেনি: 3টি/)).toBeInTheDocument();
    const why = await within(dialog).findByRole('textbox', { name: /হিসাব না মেলার কারণ/ });
    // the close waits for the reason of the difference
    expect(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' })).toBeDisabled();
    await user.type(why, 'তিনটি প্যাকেট পথে ভিজে নষ্ট');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    await waitFor(() =>
      expect(moves).toEqual([
        { reason: 'কাজ শেষ' },
        { reason: 'কাজ শেষ', stockDifferenceReason: 'তিনটি প্যাকেট পথে ভিজে নষ্ট' },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('asks why returned money is still out when the close is refused for it, and sends it', async () => {
    refreshAs(PM);
    serve('closing');
    const moves: unknown[] = [];
    server.use(
      http.post(`*/api/v1/projects/${ID}/close`, async ({ request }) => {
        const body = (await request.json()) as { returnOutstandingReason?: string };
        moves.push(body);
        if (!body.returnOutstandingReason)
          return HttpResponse.json(
            {
              error: {
                code: 'payment.returns_outstanding',
                message: 'ফেরতের 15000.00 টাকা এখনো আসেনি। প্রকল্প বন্ধ করতে এর কারণ লিখুন।',
                requestId: 'req_y',
                params: { amount: '15000.00' },
              },
            },
            { status: 409 },
          );
        return HttpResponse.json({ data: {}, meta: {} });
      }),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    expect(await within(dialog).findByText(/ফেরতের 15000.00 টাকা এখনো আসেনি/)).toBeInTheDocument();
    const why = await within(dialog).findByRole('textbox', { name: /ফেরতের টাকা না আসার কারণ/ });
    // the close waits for the reason
    expect(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' })).toBeDisabled();
    await user.type(why, 'স্বেচ্ছাসেবক সামনের মাসে দেবেন');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    await waitFor(() =>
      expect(moves).toEqual([
        { reason: 'কাজ শেষ' },
        { reason: 'কাজ শেষ', returnOutstandingReason: 'স্বেচ্ছাসেবক সামনের মাসে দেবেন' },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('asks the reason for returned money again only after another refusal', async () => {
    refreshAs(PM);
    serve('closing');
    server.use(
      http.post(`*/api/v1/projects/${ID}/close`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'payment.returns_outstanding',
              message: 'ফেরতের 15000.00 টাকা এখনো আসেনি। প্রকল্প বন্ধ করতে এর কারণ লিখুন।',
              requestId: 'req_z',
              params: { amount: '15000.00' },
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    await within(dialog).findByRole('textbox', { name: /ফেরতের টাকা না আসার কারণ/ });
    await user.click(within(dialog).getByRole('button', { name: 'ফিরে যান' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).queryByRole('textbox', { name: /ফেরতের টাকা না আসার কারণ/ }),
    ).not.toBeInTheDocument();
  });

  it('tells before the close how far the costs passed the budget', async () => {
    refreshAs(PM);
    serve('closing');
    server.use(account('24000.00'));
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        'এই প্রকল্পের খরচ বাজেট ছাড়িয়েছে ৳ 24,000। বন্ধ করলেও এই হিসাব থেকে যাবে।',
      ),
    ).toBeInTheDocument();
    // the mark never stops the close
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    expect(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' })).toBeEnabled();
  });

  it('starts the close with the reason written when it began', async () => {
    refreshAs(PM);
    serve('closing', 'distribution', 'বিতরণ শেষ');
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /^কারণ/ })).toHaveValue('বিতরণ শেষ');
    expect(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' })).toBeEnabled();
  });

  it('names the expense claims a refused close waits for', async () => {
    refreshAs(PM);
    serve('closing');
    server.use(
      http.post(`*/api/v1/projects/${ID}/close`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'project.expenses_unsettled',
              message: '2টি খরচের দাবির নিষ্পত্তি এখনো হয়নি।',
              requestId: 'req_x',
              details: [
                {
                  path: '01900000-0000-7000-8000-0000000000e1',
                  code: 'expense_claim.unsettled',
                  message: 'রহিম উদ্দিন-এর 450.00 টাকার দাবির নিষ্পত্তি এখনো হয়নি।',
                  params: { volunteer: 'রহিম উদ্দিন', amount: '450.00', status: 'verified' },
                },
                {
                  path: '01900000-0000-7000-8000-0000000000e2',
                  code: 'expense_claim.unsettled',
                  message: 'করিম মিয়া-এর 120.50 টাকার দাবির নিষ্পত্তি এখনো হয়নি।',
                  params: { volunteer: 'করিম মিয়া', amount: '120.50', status: 'returned' },
                },
              ],
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const list = await within(dialog).findByRole('region', { name: 'পরিশোধ বাকি খরচের দাবি' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'রহিম উদ্দিন: ৳ 450, যাচাই হয়েছে, পরিশোধ বাকি',
      'করিম মিয়া: ৳ 120.50, সংশোধনের জন্য ফেরত',
    ]);
    await expectNoAxeViolations(dialog);
  });

  it('names every animal and donor a refused Qurbani close waits for, with the whole count', async () => {
    refreshAs(PM);
    serve('closing', 'qurbani');
    server.use(
      http.post(`*/api/v1/projects/${ID}/close`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'workflow.guard.template_project_close_guards',
              message: 'প্রকল্প বন্ধের শর্তগুলো এখনও পূরণ হয়নি।',
              requestId: 'req_x',
              details: [
                {
                  path: 'animal_photos.complete',
                  code: 'workflow.guard.animal_photos_complete',
                  message: '2টি পশুর তিনটি ছবি এখনও আসেনি।',
                  params: { count: '2' },
                },
                {
                  path: '01900000-0000-7000-8000-0000000000a2',
                  code: 'workflow.guard.animal_photo_missing',
                  message: 'এই পশুর তিনটি ছবি এখনও আসেনি।',
                  params: { type: 'cow', number: '2', given: 'no' },
                },
                {
                  path: '01900000-0000-7000-8000-0000000000a1',
                  code: 'workflow.guard.animal_photo_missing',
                  message: 'এই পশুর তিনটি ছবি এখনও আসেনি।',
                  params: { type: 'goat', number: '1', given: 'yes' },
                },
                {
                  path: 'donor_photos.accounted',
                  code: 'workflow.guard.donor_photos_accounted',
                  message: '60 জন ডোনারের কাছে ছবি যায়নি, কারণ লেখা হয়নি।',
                  params: { count: '60' },
                },
                {
                  path: '01900000-0000-7000-8000-0000000000d1',
                  code: 'workflow.guard.donor_photo_missing',
                  message: 'এই ডোনারের কাছে ছবি যায়নি, কারণও লেখা হয়নি।',
                  params: { name: 'আব্দুল করিম' },
                },
              ],
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'মৌসুম শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const animals = await within(dialog).findByRole('region', {
      name: 'তিনটি ছবি বাকি থাকা পশু: 2টি',
    });
    expect(
      within(animals)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'গরু-2: কাউকে দেওয়া হয়নি। “আরও কাজ” › “আবার খুলুন” চেপে বরাদ্দ দিন, তারপর আবার বন্ধ করুন।',
      'ছাগল-1: তিনটি ছবি বাকি।',
    ]);
    const donors = within(dialog).getByRole('region', { name: 'ছবি না যাওয়া ডোনার: 60 জন' });
    expect(within(donors).getByRole('listitem')).toHaveTextContent(
      'আব্দুল করিম: ছবি যায়নি, কারণ লেখা হয়নি।',
    );
    expect(within(donors).getByText('মোট 60টির মধ্যে প্রথম 1টি দেখানো হলো।')).toBeInTheDocument();
    await expectNoAxeViolations(dialog);
  });

  it('tells before a Qurbani session starts to close what stops and what goes on', async () => {
    refreshAs(PM);
    serve('active', 'qurbani');
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'বন্ধ শুরু করুন' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'বন্ধ শুরু হলে নতুন ডোনার, ভাগ বসানো, পশু বরাদ্দ আর আগাম জানানো বন্ধ হবে। যেসব পশুর ডোনারকে আগাম জানানো হয়নি, তাঁদের আগে জানিয়ে দিন। ছবি তোলা, ছবির ইমেইল আর কারণ লেখা চলবে। ফিরতে চাইলে “আরও কাজ” › “আবার খুলুন”।',
      ),
    ).toBeInTheDocument();
  });

  it('shows an RPM every tab and no lifecycle move', async () => {
    refreshAs(RPM);
    serve('active');
    open();
    expect(await tabNames()).toEqual(TABS);
    expect(screen.queryByRole('button', { name: 'বন্ধ শুরু করুন' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'আরও কাজ' })).not.toBeInTheDocument();
  });

  it('shows a self-reliance session no distribution tab', async () => {
    refreshAs(RPM);
    serve('active', 'implementation_evidence');
    open();
    expect(await tabNames()).toEqual(TABS.filter((name) => name !== 'বিতরণ'));
  });

  it('shows a session of a workflow it has no name for the tabs its components bring', async () => {
    refreshAs(RPM);
    serve('active', 'meat_distribution', undefined, [
      'application_form',
      'volunteer_assignment',
      'dispatch_receive',
      'distribution',
    ]);
    open();
    // the distribution tab from its components, and no donor tab, since it holds no donors
    expect(await tabNames()).toEqual(TABS);
    expect(screen.queryByRole('link', { name: 'ডোনার' })).not.toBeInTheDocument();
  });

  it('shows the Procurement Team only the tabs it may open, with the drawn cover and the session’s own description', async () => {
    refreshAs(PROCUREMENT);
    serve('active');
    const { container } = open();
    expect(await tabNames()).toEqual(['সারসংক্ষেপ', 'আবেদন', 'বিতরণ', 'রিপোর্ট', 'কার্যক্রম']);
    expect(container.querySelector('[data-cover-seed]')).not.toBeNull();
    expect(screen.getByText('সেশনের নিজের বিবরণ')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'সম্পাদনা' })).not.toBeInTheDocument();
  });

  it('copies the session’s address inside the app', async () => {
    refreshAs(RPM);
    serve('active');
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'লিংক কপি করুন' }));
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/admin/projects/${ID}`,
    );
  });

  describe('on a phone', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('copies the address from the menu, so the header’s buttons stay on one row', async () => {
      stubScreen(360);
      refreshAs(PM);
      serve('active');
      const user = userEvent.setup();
      open();
      const actions = await screen.findByRole('region', { name: 'প্রকল্পের কাজ' });
      await within(actions).findByRole('button', { name: 'বন্ধ শুরু করুন' });
      expect(within(actions).queryByRole('button', { name: 'লিংক কপি করুন' })).toBeNull();
      await user.click(within(actions).getByRole('button', { name: 'আরও কাজ' }));
      await user.click(await screen.findByRole('menuitem', { name: 'লিংক কপি করুন' }));
      expect(await navigator.clipboard.readText()).toBe(
        `${window.location.origin}/admin/projects/${ID}`,
      );
      expect(await screen.findByText('লিংক কপি হয়েছে।')).toBeInTheDocument();
    });

    it('keeps the copy button for a reader without a menu', async () => {
      stubScreen(360);
      refreshAs(RPM);
      serve('active');
      open();
      expect(await screen.findByRole('button', { name: 'লিংক কপি করুন' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'আরও কাজ' })).toBeNull();
    });
  });

  it('keeps the header and the tabs on another tab’s page, in its compact form', async () => {
    refreshAs(PM);
    serve('active');
    const user = userEvent.setup();
    open();
    await screen.findByText('শীতে অসহায় মানুষের পাশে');
    await user.click(screen.getByRole('link', { name: 'আবেদন' }));
    expect(await screen.findByText('the applications')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'আবেদন' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText('শীতে অসহায় মানুষের পাশে')).not.toBeInTheDocument();
  });

  it('opens the session’s forms inside the frame, under the setup tab', async () => {
    refreshAs(PM);
    serve('active');
    open(`/admin/projects/${ID}/forms`);
    expect(await screen.findByText('the forms')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'সেটআপ' })).toHaveAttribute('aria-current', 'page');
  });

  it('offers no main move on the setup, which activates at its own last step', async () => {
    refreshAs(PM);
    serve('draft');
    open(`/admin/projects/${ID}/setup`);
    expect(await screen.findByText('the setup')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'আরও কাজ' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'সক্রিয় করুন' })).not.toBeInTheDocument();
  });

  it('opens a tab not built yet on a page that says it is coming', async () => {
    refreshAs(PM);
    serve('active');
    open(`/admin/projects/${ID}/reports`);
    expect(await screen.findByText('শীঘ্রই আসছে')).toBeInTheDocument();
    expect(screen.getByText('প্রকল্পের রিপোর্ট এখানে দেখা যাবে।')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'রিপোর্ট' })).toHaveAttribute('aria-current', 'page');
  });

  it('refuses a volunteer without reading the session', async () => {
    refreshAs({ ...ME, kind: 'volunteer', roles: ['general_volunteer'] });
    let reads = 0;
    server.use(
      http.get(`*/api/v1/projects/${ID}`, () => {
        reads += 1;
        return HttpResponse.json({}, { status: 403 });
      }),
    );
    open();
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'প্রকল্পের অংশ' })).not.toBeInTheDocument();
    expect(reads).toBe(0);
  });

  it('offers to try again when the session cannot be read', async () => {
    refreshAs(PM);
    server.use(
      http.get(`*/api/v1/projects/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'server.internal',
              messageKey: 'errors.server.internal',
              message: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
              requestId: 'req_y',
            },
          },
          { status: 500 },
        ),
      ),
    );
    open();
    // a server error is asked again before it shows
    expect(
      await screen.findByRole('button', { name: 'আবার চেষ্টা করুন' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'প্রকল্পের অংশ' })).not.toBeInTheDocument();
  }, 15_000);

  it('keeps the page when the session cannot be read again after a move', async () => {
    refreshAs(PM);
    serve('active');
    const user = userEvent.setup();
    open();
    expect(await screen.findByText('the summary')).toBeInTheDocument();
    server.use(
      http.post(`*/api/v1/projects/${ID}/:action`, () => HttpResponse.json({ data: {}, meta: {} })),
      http.get(`*/api/v1/projects/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'server.internal',
              messageKey: 'errors.server.internal',
              message: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
              requestId: 'req_z',
            },
          },
          { status: 500 },
        ),
      ),
    );
    await user.click(screen.getByRole('button', { name: 'বন্ধ শুরু করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'বন্ধ শুরু করুন' }));
    expect(
      await screen.findByRole('button', { name: 'আবার চেষ্টা করুন' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.getByText('the summary')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' })).toBeInTheDocument();
    // the read is asked again on a server error before the retry shows
  }, 15_000);

  it('says so when the session does not exist', async () => {
    refreshAs(PM);
    server.use(
      http.get(`*/api/v1/projects/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'permission.not_found',
              messageKey: 'errors.permission.not_found',
              message: 'পাওয়া যায়নি',
              requestId: 'req_x',
            },
          },
          { status: 404 },
        ),
      ),
    );
    open();
    expect(await screen.findByText('এই প্রকল্প পাওয়া যায়নি।')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'প্রকল্পের অংশ' })).not.toBeInTheDocument();
  });
});
