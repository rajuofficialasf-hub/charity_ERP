import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Outlet } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { serveExports, tickedColumns } from '../../../../test/msw/exports';
import { componentsOf } from '../../../../test/msw/handlers';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { tabsFor } from '../frame/tabs';
import { DonorsPage } from './DonorsPage';
import { sheetType } from './qurbani-api';

// The donor tab of a Qurbani session: the donors of both sheets and of the hand entry, the import
// with its report and its column choice, a count changed before the placement, a donor cancelled
// with a reason, and the placement press. Made-up donors only (example.org addresses).
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };
const ID = '01900000-0000-7000-8000-0000000000d1';
const id = (n: number) => `01900000-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;
const IMPORT = id(90);

const donor = (n: number, name: string, over: object = {}) => ({
  id: id(n),
  projectId: ID,
  source: 'ssl_sheet',
  transactionId: `TXN-${n}`,
  name,
  mobile: `0171100000${n}`,
  mobileUnreadable: false,
  email: `donor${n}@example.org`,
  emailUnreadable: false,
  amount: '14000.00',
  purpose: null,
  cowShares: 1,
  goats: 0,
  sharesProposed: false,
  mismatch: false,
  approvalStatus: 'approved',
  approvedByName: null,
  comment: null,
  placed: false,
  cancelled: null,
  animals: [],
  messages: [],
  photoNote: null,
  photoState: null,
  version: `v${n}`,
  ...over,
});
const DONORS = [
  donor(1, 'আবদুল করিম'),
  donor(2, 'রহিমা খাতুন', {
    source: 'cash_form',
    transactionId: null,
    placed: true,
    photoState: 'pending',
    animals: [{ id: id(60), type: 'cow', number: 1, shares: 1 }],
    messages: [
      {
        id: id(61),
        animalId: id(60),
        kind: 'pre_notification',
        channel: 'email',
        status: 'sent',
        sentAt: '2026-06-10T04:00:00.000Z',
      },
      {
        id: id(62),
        animalId: id(60),
        kind: 'pre_notification',
        channel: 'sms',
        status: 'failed',
        sentAt: null,
      },
    ],
  }),
  donor(3, 'সালমা বেগম', { source: 'manual', cowShares: 0, goats: 0 }),
];

const previewRow = (line: number, name: string, over: object = {}) => ({
  line,
  status: 'taken',
  reason: null,
  name,
  transactionId: `TXN-${line}`,
  mobile: null,
  mobileUnreadable: false,
  email: null,
  emailUnreadable: false,
  amount: '14000.00',
  approvalStatus: null,
  cowShares: 1,
  goats: 0,
  proposed: true,
  mismatch: false,
  needsCount: false,
  ...over,
});
const preview = (over: object = {}) => ({
  id: IMPORT,
  projectId: ID,
  kind: 'ssl_sheet',
  fileName: 'donors.xlsx',
  expiresAt: '2027-01-04T00:00:00.000Z',
  headers: ['Transaction ID', 'Name', 'Phone', 'Email', 'Taka'],
  columns: { transactionId: 0, name: 1, mobile: 2, email: 3 },
  missing: ['amount'],
  unmatched: [],
  prices: { cowShare: '14000.00', goat: '12000.00' },
  summary: {
    taken: 0,
    refused: 0,
    already: 0,
    probably: 0,
    needsCount: 0,
    mismatch: 0,
    cowShares: 0,
    goats: 0,
  },
  rows: [],
  ...over,
});
const READ = preview({
  columns: { transactionId: 0, name: 1, mobile: 2, email: 3, amount: 4 },
  missing: [],
  summary: {
    taken: 5,
    refused: 1,
    already: 0,
    probably: 1,
    needsCount: 0,
    mismatch: 0,
    cowShares: 5,
    goats: 1,
  },
  rows: [
    previewRow(2, 'আবদুল্লাহ'),
    previewRow(7, 'নাম ছাড়া সারি', { status: 'refused', reason: 'name_missing', name: null }),
    previewRow(8, 'আবদুল করিম', { status: 'probably' }),
  ],
});

let listed: Record<string, string>[];
let uploads: { query: Record<string, string>; type: string | null; size: number }[];
let chosenColumns: unknown[];
let confirmed: { key: string | null; body: unknown }[];
let patched: { ifMatch: string | null; body: unknown }[];
let cancelled: unknown[];
let placements: (string | null)[];

beforeEach(() => {
  resetClientForTests();
  listed = [];
  uploads = [];
  chosenColumns = [];
  confirmed = [];
  patched = [];
  cancelled = [];
  placements = [];
  server.use(
    http.get(`*/api/v1/projects/${ID}/donors`, ({ request }) => {
      listed.push(Object.fromEntries(new URL(request.url).searchParams));
      return HttpResponse.json({
        data: DONORS,
        meta: { nextCursor: null, prevCursor: null, total: 3 },
      });
    }),
    http.post(`*/api/v1/projects/${ID}/donor-imports`, async ({ request }) => {
      uploads.push({
        query: Object.fromEntries(new URL(request.url).searchParams),
        type: request.headers.get('content-type'),
        size: (await request.arrayBuffer()).byteLength,
      });
      return HttpResponse.json({ data: preview(), meta: {} }, { status: 201 });
    }),
    http.put(`*/api/v1/donor-imports/${IMPORT}/columns`, async ({ request }) => {
      chosenColumns.push(await request.json());
      return HttpResponse.json({ data: READ, meta: {} });
    }),
    http.post(`*/api/v1/donor-imports/${IMPORT}/confirm`, async ({ request }) => {
      confirmed.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
      return HttpResponse.json({
        data: {
          id: IMPORT,
          projectId: ID,
          taken: 5,
          takenAsNew: 1,
          already: 0,
          probablySkipped: 0,
          refused: 1,
          donorIds: [],
        },
        meta: {},
      });
    }),
    http.patch(`*/api/v1/donors/:donorId/shares`, async ({ request, params }) => {
      const body = (await request.json()) as { cowShares: number; goats: number };
      patched.push({ ifMatch: request.headers.get('if-match'), body });
      const found = DONORS.find((d) => d.id === params.donorId)!;
      return HttpResponse.json({ data: { ...found, ...body }, meta: {} });
    }),
    http.post(`*/api/v1/donors/:donorId/cancel`, async ({ request, params }) => {
      cancelled.push(await request.json());
      const found = DONORS.find((d) => d.id === params.donorId)!;
      return HttpResponse.json({
        data: { ...found, cancelled: { at: '2026-12-28T10:00:00.000Z', reason: 'ভুল ডোনার' } },
        meta: {},
      });
    }),
    http.post(`*/api/v1/projects/${ID}/animal-placement`, ({ request }) => {
      placements.push(request.headers.get('idempotency-key'));
      return HttpResponse.json({
        data: {
          placedDonors: 3,
          cows: 2,
          goats: 1,
          shares: 9,
          needsCount: [{ id: id(3), name: 'সালমা বেগম' }],
        },
        meta: {},
      });
    }),
  );
});

const open = async (me: Me = RPM, search = '') => {
  refreshAs(me);
  const view = renderApp(<DonorsPage />, 'bn', {
    path: '/admin/projects/:projectId/donors',
    initialPath: `/admin/projects/${ID}/donors${search}`,
  });
  await screen.findAllByText('আবদুল করিম');
  return view;
};

describe('the tabs of a Qurbani session', () => {
  it('has the donor tab on a Qurbani session only', () => {
    const keys = (workflowKey: 'qurbani' | 'distribution') =>
      tabsFor(RPM, { workflowKey, components: componentsOf(workflowKey) }).map((tab) => tab.key);
    expect(keys('qurbani')).toContain('donors');
    expect(keys('distribution')).not.toContain('donors');
  });

  it('follows the donors and animals component, whatever the workflow is called', () => {
    const keys = (components: string[]) =>
      tabsFor(RPM, { workflowKey: 'meat_share', components }).map((tab) => tab.key);
    expect(keys(['application_form', 'distribution', 'donors_animals'])).toEqual(
      expect.arrayContaining(['distribution', 'donors', 'animals']),
    );
    const without = keys(['application_form', 'distribution']);
    expect(without).toContain('distribution');
    expect(without).not.toContain('donors');
    expect(without).not.toContain('animals');
    // a qurbani session whose donors and animals are switched off has neither tab
    expect(
      tabsFor(RPM, { workflowKey: 'qurbani', components: [] }).map((t) => t.key),
    ).not.toContain('donors');
  });

  it('gives a Qurbani session the distribution and account tabs of any distribution', () => {
    const keys = tabsFor(RPM, {
      workflowKey: 'qurbani',
      components: componentsOf('qurbani'),
    }).map((tab) => tab.key);
    expect(keys).toEqual(
      expect.arrayContaining(['applications', 'distribution', 'accounts', 'donors', 'animals']),
    );
    expect(keys).not.toContain('construction');
  });
});

describe('sheetType', () => {
  it('reads the type of a sheet from its name when the browser gives none', () => {
    expect(sheetType({ name: 'a.CSV', type: '' })).toBe('text/csv');
    expect(sheetType({ name: 'a.xlsx', type: '' })).toMatch(/spreadsheetml/);
    expect(sheetType({ name: 'a.pdf', type: 'application/pdf' })).toBeNull();
  });
});

describe('DonorsPage', () => {
  it('lists the donors with their source, counts and state, the missing count asked for', async () => {
    const { container } = await open();
    const karim = screen.getByRole('row', { name: /আবদুল করিম/ });
    expect(within(karim).getByText('SSL')).toBeInTheDocument();
    expect(within(karim).getByText('ভাগ বসানো বাকি')).toBeInTheDocument();
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(rahima).getByText('নগদ')).toBeInTheDocument();
    expect(within(rahima).getByText('ভাগ বসানো হয়ে গেছে')).toBeInTheDocument();
    expect(within(rahima).getByText('গরু-1')).toBeInTheDocument();
    // a placed donor's counts are no longer changed here
    expect(within(rahima).queryByRole('button', { name: 'ভাগ বদলান' })).not.toBeInTheDocument();
    const salma = screen.getByRole('row', { name: /সালমা বেগম/ });
    expect(within(salma).getByText('হাতে লেখা')).toBeInTheDocument();
    expect(within(salma).getByText('ভাগের সংখ্যা দিন')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('shows an official outside the donor roles the refusal and asks for no donor', async () => {
    refreshAs({ ...ME, roles: ['finance_team'] });
    renderApp(<DonorsPage />, 'bn', {
      path: '/admin/projects/:projectId/donors',
      initialPath: `/admin/projects/${ID}/donors`,
    });
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeInTheDocument();
    expect(listed).toHaveLength(0);
  });

  it('keeps a filter in the address and asks the server for it', async () => {
    await open(RPM, '?source=cash_form');
    await waitFor(() => expect(listed.at(-1)).toMatchObject({ source: 'cash_form' }));
    expect(screen.getByRole('button', { name: /উৎস: নগদ/ })).toBeInTheDocument();
  });

  it('imports a sheet: a missing column chosen, the report read, a row probably in taken as new', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ডোনার শীট আমদানি' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার শীট আমদানি' }));
    expect(dialog.getByRole('radio', { name: 'SSL শীট' })).toBeChecked();
    await user.upload(
      dialog.getByLabelText(/ফাইল/, { selector: 'input' }),
      new File(['Transaction ID,Name\n'], 'donors.csv', { type: 'text/csv' }),
    );
    await dialog.findByText('কিছু কলাম খুঁজে পাওয়া যায়নি');
    expect(uploads[0]).toMatchObject({
      query: { kind: 'ssl_sheet', fileName: 'donors.csv' },
      type: 'text/csv',
    });
    // the confirm waits for the column
    expect(dialog.getByRole('button', { name: 'নিশ্চিত করুন' })).toBeDisabled();
    await user.click(dialog.getByRole('combobox', { name: /টাকা/ }));
    await user.click(await screen.findByRole('option', { name: 'Taka' }));
    await user.click(dialog.getByRole('button', { name: 'কলাম বসান' }));
    expect(await dialog.findByText('5টি সারি নেওয়া যাবে')).toBeInTheDocument();
    expect(chosenColumns).toEqual([{ columns: { amount: 4 } }]);
    expect(dialog.getByText('1টি সারি নেওয়া যাবে না')).toBeInTheDocument();
    const refused = dialog.getByRole('row', { name: /সারি 7/ });
    expect(within(refused).getByText('নাম নেই')).toBeInTheDocument();
    const probably = dialog.getByRole('row', { name: /সারি 8/ });
    await user.click(within(probably).getByRole('checkbox', { name: 'নতুন ডোনার হিসেবে নিন' }));
    await user.click(dialog.getByRole('button', { name: 'নিশ্চিত করুন' }));
    expect(await screen.findByText('6জন ডোনার যোগ হয়েছে।')).toBeInTheDocument();
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]!.body).toEqual({ newLines: [8] });
    expect(confirmed[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a file that is no sheet before it is sent', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await open();
    await user.click(screen.getByRole('button', { name: 'ডোনার শীট আমদানি' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার শীট আমদানি' }));
    await user.upload(
      dialog.getByLabelText(/ফাইল/, { selector: 'input' }),
      new File(['%PDF'], 'donors.pdf', { type: 'application/pdf' }),
    );
    expect(await dialog.findByText('donors.pdf: এই ধরনের ফাইল নেওয়া যায় না')).toBeInTheDocument();
    expect(uploads).toHaveLength(0);
  });

  it('changes a count before the placement under the version read', async () => {
    const user = userEvent.setup();
    await open();
    const karim = screen.getByRole('row', { name: /আবদুল করিম/ });
    await user.click(within(karim).getByRole('button', { name: 'ভাগ বদলান' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'আবদুল করিম: ভাগ বদলান' }));
    const cows = dialog.getByRole('textbox', { name: 'গরুর ভাগ' });
    await user.clear(cows);
    await user.type(cows, '৩');
    await user.type(dialog.getByRole('textbox', { name: 'ছাগল' }), '2');
    await user.click(dialog.getByRole('button', { name: 'বদলান' }));
    expect(await screen.findByText('আবদুল করিম-এর ভাগ বদলানো হয়েছে।')).toBeInTheDocument();
    expect(patched).toEqual([{ ifMatch: 'v1', body: { cowShares: 3, goats: 2 } }]);
  });

  it('says in the counts dialog that the donor changed meanwhile', async () => {
    server.use(
      http.patch('*/api/v1/donors/:donorId/shares', () =>
        HttpResponse.json(
          {
            error: {
              code: 'version.stale',
              messageKey: 'errors.version.stale',
              message: 'stale',
              requestId: 'req_s',
            },
          },
          { status: 412 },
        ),
      ),
    );
    const user = userEvent.setup();
    await open();
    const karim = screen.getByRole('row', { name: /আবদুল করিম/ });
    await user.click(within(karim).getByRole('button', { name: 'ভাগ বদলান' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'আবদুল করিম: ভাগ বদলান' }));
    await user.type(dialog.getByRole('textbox', { name: 'ছাগল' }), '2');
    await user.click(dialog.getByRole('button', { name: 'বদলান' }));
    expect(
      await dialog.findByText(
        'এর মধ্যে অন্য কেউ ডোনারটি বদলেছেন। তালিকা নতুন করে খুলে আবার চেষ্টা করুন।',
      ),
    ).toBeInTheDocument();
  });

  it('cancels a donor with a reason', async () => {
    const user = userEvent.setup();
    await open(EXECUTIVE);
    // a Project Executive manages donors but does not import a sheet
    expect(screen.queryByRole('button', { name: 'ডোনার শীট আমদানি' })).not.toBeInTheDocument();
    const salma = screen.getByRole('row', { name: /সালমা বেগম/ });
    await user.click(within(salma).getByRole('button', { name: 'বাতিল করুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'সালমা বেগম: ডোনার বাতিল' }));
    await user.type(dialog.getByRole('textbox'), 'ভুল ডোনার');
    await user.click(dialog.getByRole('button', { name: 'বাতিল করুন' }));
    expect(await screen.findByText('সালমা বেগম বাতিল হয়েছেন।')).toBeInTheDocument();
    expect(cancelled).toEqual([{ reason: 'ভুল ডোনার' }]);
  });

  it('places the shares and says what it made, naming the donors without a count', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ভাগ বসান' }));
    expect(await screen.findByText('2টি গরু, 1টি ছাগল তৈরি হয়েছে')).toBeInTheDocument();
    expect(
      screen.getByText('1জন ডোনারের ভাগের সংখ্যা দেওয়া নেই, তাই তাঁদের ভাগ বসানো হয়নি:'),
    ).toBeInTheDocument();
    // a second press is a new placement with a key of its own
    await user.click(screen.getByRole('button', { name: 'ভাগ বসান' }));
    await waitFor(() => expect(placements).toHaveLength(2));
    expect(placements[0]).not.toBe(placements[1]);
  });

  it('says to try again when the placement press never reached the server', async () => {
    server.use(http.post(`*/api/v1/projects/${ID}/animal-placement`, () => HttpResponse.error()));
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ভাগ বসান' }));
    expect(await screen.findByText('কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।')).toBeInTheDocument();
  });

  it('lists every row probably already in first, past the rows the dialog shows, and leaves out the rows already in', async () => {
    const many = preview({
      columns: { transactionId: 0, name: 1, mobile: 2, email: 3, amount: 4 },
      missing: [],
      summary: { ...READ.summary, taken: 0, refused: 201, already: 30, probably: 1 },
      rows: [
        ...Array.from({ length: 30 }, (_, i) =>
          previewRow(2 + i, `পুরনো ${i}`, { status: 'already' }),
        ),
        ...Array.from({ length: 201 }, (_, i) =>
          previewRow(40 + i, '', { status: 'refused', reason: 'name_missing', name: null }),
        ),
        previewRow(400, 'শেষের ডোনার', { status: 'probably' }),
      ],
    });
    server.use(
      http.post(`*/api/v1/projects/${ID}/donor-imports`, () =>
        HttpResponse.json({ data: many, meta: {} }, { status: 201 }),
      ),
    );
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ডোনার শীট আমদানি' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার শীট আমদানি' }));
    await user.upload(
      dialog.getByLabelText(/ফাইল/, { selector: 'input' }),
      new File(['x'], 'donors.csv', { type: 'text/csv' }),
    );
    const last = await dialog.findByRole('row', { name: /সারি 400/ });
    expect(
      within(last).getByRole('checkbox', { name: 'নতুন ডোনার হিসেবে নিন' }),
    ).toBeInTheDocument();
    expect(dialog.queryByRole('row', { name: /পুরনো 0/ })).not.toBeInTheDocument();
  }, 20_000);

  it('exports the session’s donors with the filters the list shows', async () => {
    const { bodies, columnUrls } = serveExports('donors');
    const user = userEvent.setup();
    await open(RPM, '?source=cash_form');
    await user.click(screen.getByRole('button', { name: 'এক্সপোর্ট' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(tickedColumns(dialog).length).toBeGreaterThan(0));
    expect(columnUrls[0]?.searchParams.get('list')).toBe('donors');
    expect(columnUrls[0]?.searchParams.get('projectId')).toBe(ID);
    await user.click(within(dialog).getByRole('button', { name: 'এক্সপোর্ট শুরু করুন' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      kind: 'donors',
      projectId: ID,
      filters: { source: 'cash_form' },
    });
  });

  it('shows how each donor was told and sends a failed message again', async () => {
    const resent: string[] = [];
    server.use(
      http.post('*/api/v1/donor-messages/:messageId/resend', ({ params }) => {
        resent.push(String(params.messageId));
        return HttpResponse.json({ data: { id: params.messageId, status: 'queued' }, meta: {} });
      }),
    );
    const user = userEvent.setup();
    await open();
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(
      within(rahima).getByText('গরু-1 · আগাম বার্তা (ইমেইল): পাঠানো হয়েছে'),
    ).toBeInTheDocument();
    expect(
      within(rahima).getByText('গরু-1 · আগাম বার্তা (SMS): পাঠানো যায়নি'),
    ).toBeInTheDocument();
    await user.click(within(rahima).getByRole('button', { name: 'আবার পাঠান' }));
    expect(await screen.findByText('বার্তাটি আবার পাঠানো হচ্ছে।')).toBeInTheDocument();
    expect(resent).toEqual([id(62)]);
  });

  it('leaves the resend out for a Project Executive, who does not send the donors’ messages', async () => {
    await open(EXECUTIVE);
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(rahima).queryByRole('button', { name: 'আবার পাঠান' })).not.toBeInTheDocument();
  });

  it('writes why a donor’s photos could not reach them, under the version read', async () => {
    const written: { ifMatch: string | null; body: unknown }[] = [];
    server.use(
      http.put('*/api/v1/donors/:donorId/photo-note', async ({ request, params }) => {
        const body = (await request.json()) as { text: string };
        written.push({ ifMatch: request.headers.get('if-match'), body });
        const found = DONORS.find((d) => d.id === params.donorId)!;
        return HttpResponse.json({
          data: {
            ...found,
            photoState: 'noted',
            photoNote: {
              text: body.text,
              by: { id: id(90), name: 'রিয়াজ' },
              at: '2026-12-30T05:00:00.000Z',
            },
          },
          meta: {},
        });
      }),
    );
    const user = userEvent.setup();
    await open();
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(rahima).getByText('ছবি যায়নি')).toBeInTheDocument();
    await user.click(within(rahima).getByRole('button', { name: 'কারণ লিখুন' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: 'রহিমা খাতুন: ছবি কেন যায়নি' }),
    );
    await user.type(dialog.getByRole('textbox', { name: 'কারণ' }), 'ইমেইল ঠিকানা নেই');
    await user.click(dialog.getByRole('button', { name: 'রাখুন' }));
    expect(await screen.findByText('রহিমা খাতুন: কারণ লেখা হয়েছে।')).toBeInTheDocument();
    expect(written).toEqual([{ ifMatch: 'v2', body: { text: 'ইমেইল ঠিকানা নেই' } }]);
  });

  it('asks the server for the donors whose photos are pending, and leaves the reason to those who send', async () => {
    await open(EXECUTIVE, '?photoPending=yes');
    expect(listed.at(-1)).toMatchObject({ photoPending: 'yes' });
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(rahima).getByText('ছবি যায়নি')).toBeInTheDocument();
    expect(within(rahima).queryByRole('button', { name: 'কারণ লিখুন' })).not.toBeInTheDocument();
  });

  it('keeps the dialog open and reads the list again when the donor changed meanwhile', async () => {
    server.use(
      http.put('*/api/v1/donors/:donorId/photo-note', () =>
        HttpResponse.json(
          {
            error: {
              code: 'version.stale',
              messageKey: 'errors.version.stale',
              message: 'stale',
              requestId: 'req_s',
            },
          },
          { status: 412 },
        ),
      ),
    );
    const user = userEvent.setup();
    await open();
    const before = listed.length;
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    await user.click(within(rahima).getByRole('button', { name: 'কারণ লিখুন' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: 'রহিমা খাতুন: ছবি কেন যায়নি' }),
    );
    await user.type(dialog.getByRole('textbox', { name: 'কারণ' }), 'ইমেইল ঠিকানা নেই');
    await user.click(dialog.getByRole('button', { name: 'রাখুন' }));
    expect(
      await dialog.findByText(
        'এর মধ্যে অন্য কেউ ডোনারটি বদলেছেন। তালিকা নতুন করে খুলে আবার চেষ্টা করুন।',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'রহিমা খাতুন: ছবি কেন যায়নি' })).toBeInTheDocument();
    await waitFor(() => expect(listed.length).toBeGreaterThan(before));
  });

  it('keeps the written reasons on a closed session and takes no new one', async () => {
    refreshAs(RPM);
    const project = {
      id: ID,
      code: 'QRB',
      year: 2026,
      name: { bn: 'কোরবানি', en: 'Qurbani' },
      status: 'closed',
    };
    renderApp(<Outlet context={{ project, etag: '"p1"' }} />, 'bn', {
      path: '/admin/projects/:projectId',
      initialPath: `/admin/projects/${ID}/donors`,
      children: [{ path: 'donors', element: <DonorsPage /> }],
    });
    await screen.findAllByText('আবদুল করিম');
    const rahima = screen.getByRole('row', { name: /রহিমা খাতুন/ });
    expect(within(rahima).getByText('ছবি যায়নি')).toBeInTheDocument();
    expect(within(rahima).queryByRole('button', { name: 'কারণ লিখুন' })).not.toBeInTheDocument();
  });

  it('adds a donor by hand with the writer as approver', async () => {
    const made: unknown[] = [];
    server.use(
      http.post(`*/api/v1/projects/${ID}/donors`, async ({ request }) => {
        made.push(await request.json());
        return HttpResponse.json(
          { data: donor(9, 'নতুন ডোনার', { source: 'manual' }), meta: {} },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ডোনার যোগ করুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার যোগ করুন' }));
    expect(dialog.getByText('এই ডোনারের অনুমোদনকারী হিসেবে আপনার নাম থাকবে।')).toBeInTheDocument();
    await user.type(dialog.getByRole('textbox', { name: /নাম/ }), 'নতুন ডোনার');
    await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '২৮০০০');
    await user.type(dialog.getByRole('textbox', { name: 'গরুর ভাগ' }), '2');
    await user.click(dialog.getByRole('button', { name: 'যোগ করুন' }));
    expect(await screen.findByText('নতুন ডোনার যোগ হয়েছেন।')).toBeInTheDocument();
    expect(made).toEqual([{ name: 'নতুন ডোনার', amount: '28000', cowShares: 2, goats: 0 }]);
  });

  describe('the counts proposed from the amount', () => {
    const priced = () =>
      server.use(
        http.get(`*/api/v1/projects/${ID}/components`, () =>
          HttpResponse.json({
            data: [
              {
                componentKey: 'donors_animals',
                enabled: true,
                settings: { cow_share_price: '14000.00', goat_price: '16000.00' },
              },
            ],
            meta: {},
          }),
        ),
      );
    const startEntry = async () => {
      priced();
      const user = userEvent.setup();
      await open();
      await user.click(screen.getByRole('button', { name: 'ডোনার যোগ করুন' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার যোগ করুন' }));
      return { user, dialog };
    };

    it('proposes one cow share for the price of one', async () => {
      const { user, dialog } = await startEntry();
      await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '14000');
      await user.click(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' }));
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('1');
      expect(dialog.getByRole('textbox', { name: 'ছাগল' })).toHaveValue('');
      expect(dialog.getByText(/সেশনের দাম ধরে সংখ্যা বসানো হয়েছে/)).toBeInTheDocument();
    });

    it('proposes two goats for twice a goat, and keeps a count already typed', async () => {
      const { user, dialog } = await startEntry();
      await user.type(dialog.getByRole('textbox', { name: 'গরুর ভাগ' }), '3');
      await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '32000');
      await user.click(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' }));
      expect(dialog.getByRole('textbox', { name: 'ছাগল' })).toHaveValue('2');
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('3');
    });

    it('says when the amount buys no whole count', async () => {
      const { user, dialog } = await startEntry();
      await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '5000');
      await user.click(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' }));
      expect(dialog.getByText(/এই টাকা থেকে সংখ্যা বের করা যায়নি/)).toBeInTheDocument();
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('');
    });

    it('replaces its own earlier proposal when the amount is corrected', async () => {
      const { user, dialog } = await startEntry();
      const amount = dialog.getByRole('textbox', { name: /টাকা/ });
      const propose = () => user.click(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' }));
      await user.type(amount, '14000');
      await propose();
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('1');
      await user.clear(amount);
      await user.type(amount, '32000');
      // the note about the first amount does not stay beside the second
      expect(dialog.queryByText(/সেশনের দাম ধরে সংখ্যা বসানো হয়েছে/)).toBeNull();
      await propose();
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('');
      expect(dialog.getByRole('textbox', { name: 'ছাগল' })).toHaveValue('2');
    });

    it('warns when the amount does not fit a whole cow', async () => {
      const { user, dialog } = await startEntry();
      await user.click(dialog.getByRole('combobox', { name: /উদ্দেশ্য/ }));
      await user.click(screen.getByRole('option', { name: 'পূর্ণ গরু' }));
      await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '5000');
      await user.click(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' }));
      expect(dialog.getByRole('textbox', { name: 'গরুর ভাগ' })).toHaveValue('7');
      expect(dialog.getByText(/টাকার পরিমাণ সেশনের দামের সঙ্গে মেলে না/)).toBeInTheDocument();
    });

    it('offers no proposal while the prices cannot be read, and says so', async () => {
      server.use(
        http.get(`*/api/v1/projects/${ID}/components`, () =>
          HttpResponse.json(
            {
              error: {
                code: 'permission.denied',
                messageKey: 'errors.permission.denied',
                message: 'অনুমতি নেই',
                requestId: 'req_p',
              },
            },
            { status: 403 },
          ),
        ),
      );
      const user = userEvent.setup();
      await open();
      await user.click(screen.getByRole('button', { name: 'ডোনার যোগ করুন' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার যোগ করুন' }));
      await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '14000');
      expect(await dialog.findByText(/সেশনের দাম পড়া যায়নি/)).toBeInTheDocument();
      expect(dialog.getByRole('button', { name: 'টাকা থেকে প্রস্তাব' })).toBeDisabled();
    });
  });

  it('says in the hand entry why the server refused the donor', async () => {
    server.use(
      http.post(`*/api/v1/projects/${ID}/donors`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'project.read_only',
              messageKey: 'errors.project.read_only',
              message: 'এই সেশন এখন শুধু দেখা যায়।',
              requestId: 'req_r',
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'ডোনার যোগ করুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'ডোনার যোগ করুন' }));
    await user.type(dialog.getByRole('textbox', { name: /নাম/ }), 'নতুন ডোনার');
    await user.type(dialog.getByRole('textbox', { name: /টাকা/ }), '২৮০০০');
    await user.type(dialog.getByRole('textbox', { name: 'গরুর ভাগ' }), '2');
    await user.click(dialog.getByRole('button', { name: 'যোগ করুন' }));
    expect(await dialog.findByText('এই সেশন এখন শুধু দেখা যায়।')).toBeInTheDocument();
  });
});
