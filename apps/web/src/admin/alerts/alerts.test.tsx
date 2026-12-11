import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { DAMAGED, OTHER_SESSION, serveAlerts, UNBALANCED, WAITING } from '../../../test/msw/alerts';
import { SESSION } from '../../../test/msw/dashboard';
import { server } from '../../../test/msw/server';
import { fakeUploadServer } from '../../../test/upload-server';
import { resetClientForTests } from '../../api/client';
import { AlertsPage } from './AlertsPage';

// jsdom draws no canvas: the photo goes up as picked, with no metadata of its own
vi.mock('../../lib/compress', () => ({ compressImage: vi.fn(async (file: File) => file) }));
vi.mock('../../lib/photo-meta', () => ({ readPhotoMeta: vi.fn(async () => ({})) }));

// The alerts of every session a reader reaches: the open and the closed ones, narrowed by kind
// and by session, a page at a time, with the view kept in the address. Test data only.
const MONITORING: Me = { ...ME, roles: ['monitoring_team'] };
const PM: Me = { ...ME, roles: ['program_manager'] };
const MEDIA: Me = { ...ME, roles: ['media_team'] };

/** Serves the alerts and the sessions the filter offers. */
function serve(served: Parameters<typeof serveAlerts>[0] = {}) {
  server.use(
    http.get('*/api/v1/projects', () =>
      HttpResponse.json({
        data: [
          {
            id: SESSION,
            code: 'WNT',
            year: 2026,
            name: { bn: 'শীতবস্ত্র বিতরণ', en: 'Winter clothing' },
            sessionLabel: '2026-27',
            status: 'active',
          },
        ],
        meta: { nextCursor: null },
      }),
    ),
  );
  return serveAlerts(served);
}

const open = (search = '', locale: 'bn' | 'en' = 'bn') =>
  renderApp(<AlertsPage />, locale, {
    path: '/admin/alerts',
    initialPath: `/admin/alerts${search}`,
  });

/** The row of the alert of a kind. */
const rowOf = async (table: HTMLElement, kind: string) =>
  (await within(table).findByRole('rowheader', { name: kind })).closest('tr') as HTMLElement;

beforeEach(() => {
  resetClientForTests();
});

describe('the alerts page', () => {
  it('lists the open alerts of every session, each leading to its session, without accessibility violations', async () => {
    refreshAs(MONITORING);
    const asked = serve();
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'সতর্কবার্তা' })).toBeVisible();
    const tabs = screen.getByRole('tablist', { name: 'সতর্কবার্তার অবস্থা' });
    expect(within(tabs).getByRole('tab', { name: 'খোলা' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const table = await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
        .slice(0, 4),
    ).toEqual(['ধরন', 'কী হয়েছে', 'কোথায়', 'কবে থেকে']);
    const waiting = await rowOf(table, 'রিভিউয়ের অপেক্ষায় আবেদন');
    expect(waiting).toHaveTextContent('12টি আবেদন 7 দিনের বেশি রিভিউয়ের অপেক্ষায় আছে।');
    expect(waiting).toHaveTextContent('এলাকা: ঢাকা');
    expect(waiting).toHaveTextContent('3 দিন ধরে');
    expect(within(waiting).getByRole('link', { name: 'শীতবস্ত্র বিতরণ' })).toHaveAttribute(
      'href',
      `/admin/projects/${SESSION}#alerts`,
    );
    expect(within(table).getAllByRole('rowheader')).toHaveLength(3);
    expect(asked.list).toEqual(['?status=open&page=1&limit=25']);
    await expectNoAxeViolations(container);
  });

  it('opens the view an address names: the closed alerts of a kind and a session', async () => {
    refreshAs(MONITORING);
    const asked = serve();
    open(`?status=resolved&kind=damaged_goods&projectId=${OTHER_SESSION}`);
    const table = await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    const closed = await rowOf(table, 'মাল নষ্ট বা হারিয়েছে');
    expect(asked.list).toEqual([
      `?kind=damaged_goods&projectId=${OTHER_SESSION}&status=resolved&page=1&limit=25`,
    ]);
    expect(within(table).getByRole('columnheader', { name: 'কবে বন্ধ' })).toBeInTheDocument();
    expect(closed).toHaveTextContent('আয়েশা সিদ্দিকা বন্ধ করেছেন, 22-11-2026');
    expect(closed).toHaveTextContent('মন্তব্য: নতুন মাল পাঠানো হয়েছে');
    expect(closed).toHaveTextContent('স্বেচ্ছাসেবক: করিম উদ্দিন');
    // a closed alert is only read
    expect(screen.queryByRole('button', { name: 'বন্ধ করুন' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'বন্ধ' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the tab and the kind a reader chooses in the address', async () => {
    const user = userEvent.setup();
    refreshAs(MONITORING);
    const asked = serve({ total: 60 });
    const { router } = open('?page=2');
    await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    expect(asked.list).toEqual(['?status=open&page=2&limit=25']);

    // a new filter starts at the first page
    await user.click(screen.getByRole('combobox', { name: /ধরন/ }));
    await user.click(await screen.findByRole('option', { name: 'মালের হিসাব মেলেনি' }));
    await waitFor(() =>
      expect(asked.list.at(-1)).toBe('?kind=stock_unbalanced&status=open&page=1&limit=25'),
    );
    expect(router.state.location.search).toBe('?kind=stock_unbalanced');
    const table = screen.getByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    await waitFor(() => expect(within(table).getAllByRole('rowheader')).toHaveLength(1));

    await user.click(screen.getByRole('tab', { name: 'বন্ধ' }));
    await waitFor(() =>
      expect(asked.list.at(-1)).toBe('?kind=stock_unbalanced&status=resolved&page=1&limit=25'),
    );
    expect(router.state.location.search).toBe('?status=resolved&kind=stock_unbalanced');
    expect(await screen.findByText('বন্ধ হওয়া সতর্কবার্তা নেই')).toBeInTheDocument();
  });

  it('narrows the alerts to a session the reader picks', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    const asked = serve();
    const { router } = open();
    await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    await user.click(await screen.findByRole('combobox', { name: /প্রকল্প/ }));
    await user.click(
      await screen.findByRole('option', { name: 'শীতবস্ত্র বিতরণ · 2026-27 (WNT)' }),
    );
    await waitFor(() =>
      expect(asked.list.at(-1)).toBe(`?projectId=${SESSION}&status=open&page=1&limit=25`),
    );
    expect(router.state.location.search).toBe(`?projectId=${SESSION}`);
  });

  it('reads the next page by its number', async () => {
    const user = userEvent.setup();
    refreshAs(MONITORING);
    const asked = serve({ total: 60 });
    const { router } = open();
    const table = await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    await rowOf(table, 'মালের হিসাব মেলেনি');
    const frame = table.closest('.MuiCard-root') as HTMLElement;
    await user.click(within(frame).getByRole('button', { name: /পৃষ্ঠা 2|2/ }));
    await waitFor(() => expect(asked.list.at(-1)).toBe('?status=open&page=2&limit=25'));
    expect(router.state.location.search).toBe('?page=2');
  });

  it('closes an alert from its row with a comment, and the row leaves the open ones', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    const asked = serve();
    open();
    const table = await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    const unbalanced = await rowOf(table, 'মালের হিসাব মেলেনি');
    // the alerts the system closes carry no close
    expect(within(table).getAllByRole('button', { name: 'বন্ধ করুন' })).toHaveLength(1);
    await user.click(within(unbalanced).getByRole('button', { name: 'বন্ধ করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'সতর্কবার্তা বন্ধ করুন' });
    const confirm = within(dialog).getByRole('button', { name: 'বন্ধ করুন' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'গুনে মেলানো হয়েছে');
    await user.click(confirm);
    expect(await screen.findByText('সতর্কবার্তা বন্ধ হয়েছে')).toBeInTheDocument();
    expect(asked.closes).toEqual([
      { id: UNBALANCED.id, ifMatch: UNBALANCED.version, comment: 'গুনে মেলানো হয়েছে' },
    ]);
    await waitFor(() =>
      expect(
        within(table).queryByRole('rowheader', { name: 'মালের হিসাব মেলেনি' }),
      ).not.toBeInTheDocument(),
    );
    // with no alert left to close, the rows carry no close
    expect(screen.queryByRole('button', { name: 'বন্ধ করুন' })).not.toBeInTheDocument();
  });

  it('goes back to the last page that holds alerts when the only alert of a page is closed', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    // a full page of alerts the system closes, and one more that a person closes
    const page = Array.from({ length: 25 }, (_, i) => ({
      ...WAITING,
      id: `01900000-0000-7000-8000-00000000b${String(i).padStart(3, '0')}`,
    }));
    const asked = serve({ open: [...page, UNBALANCED] });
    const { router } = open('?page=2');
    const table = await screen.findByRole('table', { name: 'সতর্কবার্তার তালিকা' });
    const unbalanced = await rowOf(table, 'মালের হিসাব মেলেনি');
    await user.click(within(unbalanced).getByRole('button', { name: 'বন্ধ করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'সতর্কবার্তা বন্ধ করুন' });
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'মিলেছে');
    await user.click(within(dialog).getByRole('button', { name: 'বন্ধ করুন' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() => expect(asked.list.at(-1)).toBe('?status=open&page=1&limit=25'));
    await waitFor(() => expect(within(table).getAllByRole('rowheader')).toHaveLength(25));
    expect(screen.queryByText('খোলা সতর্কবার্তা নেই')).not.toBeInTheDocument();
    expect(screen.getByText('সতর্কবার্তা বন্ধ হয়েছে')).toBeInTheDocument();
  });

  it('tells that the photo of damaged goods has not come, and takes it from the alert', async () => {
    refreshAs(PM);
    const damaged = { ...DAMAGED };
    const waiting = {
      ...DAMAGED,
      id: '01900000-0000-7000-8000-00000000a006',
      photos: { ...DAMAGED.photos, mayAdd: false },
    };
    serve({ open: [damaged, waiting] });
    const uploads = fakeUploadServer();
    uploads.virusScan = 'skipped';
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const user = userEvent.setup();
    open();
    // a reader who may not upload to the row reads the note and has no button
    expect(await screen.findAllByText('ছবি আসেনি')).toHaveLength(2);
    const add = screen.getAllByRole('button', { name: 'ছবি যোগ করুন' });
    expect(add).toHaveLength(1);
    await user.click(add[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'নষ্ট মালের ছবি যোগ করুন' });
    // the next read of the alerts finds the photo in
    damaged.photos = { ...DAMAGED.photos, in: true, mayAdd: false };
    await user.upload(
      within(dialog).getByLabelText('গ্যালারি থেকে নিন'),
      new File([new Uint8Array(64)], 'damage.jpg', { type: 'image/jpeg' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(uploads.creates[0]).toMatchObject({
      kind: 'distribution_proof',
      entityType: 'activity',
      entityId: DAMAGED.photos.activityId,
      slot: 'distribution_proof',
    });
    expect(await screen.findByText('ছবি এসেছে')).toBeInTheDocument();
    expect(screen.getAllByText('ছবি আসেনি')).toHaveLength(1);
  });

  it('says that no alert is open', async () => {
    refreshAs(MONITORING);
    serve({ open: [] });
    open();
    expect(await screen.findByText('খোলা সতর্কবার্তা নেই')).toBeInTheDocument();
  });

  it('reads well in English', async () => {
    refreshAs(MONITORING);
    serve();
    open('', 'en');
    expect(await screen.findByRole('heading', { name: 'Alerts' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'List of alerts' });
    const waiting = await rowOf(table, 'Applications waiting for review');
    expect(waiting).toHaveTextContent('12 applications have waited more than 7 days for review.');
    expect(waiting).toHaveTextContent('Area: Dhaka');
    expect(waiting).toHaveTextContent('For 3 days');
  });

  it('is closed to the Media Team', async () => {
    refreshAs(MEDIA);
    const asked = serve();
    open();
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(asked.list).toEqual([]);
  });
});
