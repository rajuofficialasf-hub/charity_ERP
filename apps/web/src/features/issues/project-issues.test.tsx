import type { Me } from '@css/shared/auth';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { PROJECT_ID, serveIssues, SOLVED_ISSUE } from '../../../test/msw/issues';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import type { IssueSet } from '../../api/schemas/sync';
import { offlineDb } from '../../offline/db';
import { queuedIssues, queueIssue } from '../../offline/issues-store';
import { afterSignIn } from '../../offline/keys';
import { apply, applyResult } from '../../offline/outbox';
import { applySnapshot } from '../../offline/snapshot';
import { ProjectIssuesPage } from './ProjectIssuesPage';

// The problems of a project on the volunteer's phone: told without network with a photo, refused
// and let go, and the ones the office has, with a solved one opened again. Test data only.

// jsdom has no camera: the shutter hands the page a photo at once
vi.mock('@/ui', async (original) => {
  const ui = await original<typeof Ui>();
  return {
    ...ui,
    CameraCapture: ({ open, label, onCapture }: CameraCaptureProps) =>
      open ? (
        <div role="dialog" aria-label={label}>
          <button
            type="button"
            onClick={() =>
              onCapture({
                file: new File([new Uint8Array(64)], 'shot.jpg', { type: 'image/jpeg' }),
                capturedAt: '2026-12-16T04:00:00.000Z',
              })
            }
          >
            shutter
          </button>
        </div>
      ) : null,
  };
});
// the photo is kept as taken: jsdom draws no canvas to make it smaller
const { fromCamera } = vi.hoisted(() => ({ fromCamera: vi.fn() }));
vi.mock('../distribution/row-photo', () => ({ fromCamera, fromGallery: vi.fn() }));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_paid'] };
const HOUSE = '01900000-0000-7000-8000-0000000000e2';
const SET: IssueSet = {
  projectId: PROJECT_ID,
  photoSource: 'camera_only',
  types: [{ code: 'material', label: { bn: 'মালামাল', en: 'Materials' } }],
  houses: [{ applicationId: HOUSE, appNo: 'HOU-2026-00001', beneficiaryName: 'আবদুল করিম' }],
};
const shot = () => ({
  blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
  facts: { name: 'shot.jpg', mime: 'image/jpeg', source: 'camera' as const },
});

/** The phone holds what telling a problem needs, as after a pull; the server answers the same. */
async function seedPhone(...issues: IssueSet[]) {
  const view = { ...EMPTY_SNAPSHOT, issues };
  server.use(http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })));
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, new Date());
}
const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
const open = (query = '') =>
  renderInShell(
    [{ path: 'my-projects/:projectId/issues', element: <ProjectIssuesPage /> }],
    `/my-projects/${PROJECT_ID}/issues${query}`,
  );
const form = () => screen.findByRole('form', { name: 'সমস্যা জানান' }, { timeout: 5000 });
const tell = () =>
  queueIssue({
    projectId: PROJECT_ID,
    applicationId: null,
    told: { typeCode: 'material', description: 'রড আসেনি' },
    photos: [shot()],
  });

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
  fromCamera.mockImplementation(async () => shot());
  // jsdom has no object URLs: the small previews get a stand-in address
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a problem told from the site', () => {
  it('is kept without network with its house and its photo, and shown as waiting', async () => {
    await seedPhone(SET);
    offline();
    const user = userEvent.setup();
    const { container } = open(`?house=${HOUSE}`);
    const f = await form();
    expect(within(f).getByRole('combobox', { name: /কোন ঘরে/ })).toHaveValue(
      'আবদুল করিম · HOU-2026-00001',
    );
    expect(within(f).getByText('কারও নাম বা ফোন নম্বর লিখবেন না।')).toBeInTheDocument();
    await user.click(within(f).getByRole('button', { name: 'জানান' }));
    await waitFor(() => expect(within(f).getByLabelText(/কী সমস্যা হয়েছে/)).toBeInvalid());
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.click(within(f).getByRole('combobox', { name: /ধরন/ }));
    await user.click(await screen.findByRole('option', { name: 'মালামাল' }));
    await user.type(within(f).getByLabelText(/কী সমস্যা হয়েছে/), 'ইট আসেনি');
    await user.click(within(f).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'সমস্যার ছবি' })).getByRole('button'),
    );
    expect(await within(f).findByRole('img', { name: 'ছবি 1' })).toBeInTheDocument();
    await expectNoAxeViolations(container);
    await user.click(within(f).getByRole('button', { name: 'জানান' }));

    expect(await screen.findByText('অফলাইনে রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeInTheDocument();
    expect(await screen.findByText('1টি ছবি পাঠানো বাকি')).toBeInTheDocument();
    await waitFor(() => expect(f).not.toBeInTheDocument());
    expect(screen.getByText('ইট আসেনি')).toBeInTheDocument();
    expect(screen.getByText(/নেট ছাড়াও নতুন সমস্যা জানাতে পারেন/)).toBeInTheDocument();
    expect(await queuedIssues(PROJECT_ID)).toMatchObject([
      { applicationId: HOUSE, typeCode: 'material', description: 'ইট আসেনি', photosWaiting: 1 },
    ]);
  }, 20_000);

  it('says so when a photo cannot be used, and still tells the problem', async () => {
    await seedPhone(SET);
    offline();
    fromCamera.mockRejectedValue(new Error('unreadable'));
    const user = userEvent.setup();
    open('?raise=1');
    const f = await form();
    await user.click(within(f).getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'সমস্যার ছবি' })).getByRole('button'),
    );
    expect(await within(f).findByText('ছবিটি নেওয়া যায়নি। আবার তুলুন।')).toBeInTheDocument();
    expect(within(f).getByRole('button', { name: 'জানান' })).toBeEnabled();
  });

  it('comes back with the reason, and is let go after a question', async () => {
    await seedPhone(SET);
    offline();
    const clientUuid = await tell();
    await apply([clientUuid], { type: 'flush', at: new Date() });
    await applyResult({ clientUuid, result: 'failed', code: 'issue.log_off' }, new Date());
    const user = userEvent.setup();
    open();
    expect(await screen.findByText(/সমস্যাটি নেওয়া হয়নি/, {}, { timeout: 5000 })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'মুছে দিন' }));
    const ask = await screen.findByRole('alertdialog', { name: 'সমস্যাটি মুছে দেবেন?' });
    await user.click(within(ask).getByRole('button', { name: 'মুছে দিন' }));
    expect(await screen.findByText('সমস্যাটি মুছে দেওয়া হয়েছে।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);
    expect(await offlineDb().photos.count()).toBe(0);
  });

  it('takes a refused photo again from the link of the sync centre', async () => {
    await seedPhone(SET);
    offline();
    await tell();
    const [photo] = await offlineDb().photos.toArray();
    await offlineDb().photos.update(photo!.id, { state: 'failed', failureCode: 'file.infected' });
    const user = userEvent.setup();
    open(`?retake=${photo!.id}`);
    const camera = await screen.findByRole('dialog', { name: 'সমস্যার ছবি' }, { timeout: 5000 });
    await user.click(within(camera).getByRole('button'));
    expect(
      await screen.findByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'সমস্যার ছবি' })).toBeNull();
    expect(await offlineDb().photos.toArray()).toMatchObject([{ state: 'pending' }]);
  });
});

describe('the page of a project’s problems', () => {
  it('opens under its head with the way back, and telling a problem as its main action', async () => {
    await seedPhone(SET);
    offline();
    const user = userEvent.setup();
    open('');
    const head = await screen.findByRole('region', { name: 'প্রকল্পের সমস্যা' });
    expect(within(head).getByRole('heading', { level: 1, name: 'প্রকল্পের সমস্যা' })).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(within(head).getByRole('link', { name: 'আমার প্রকল্পে ফিরে যান' })).toBeVisible();
    const tell = await screen.findByRole('button', { name: 'সমস্যা জানান' }, { timeout: 5000 });
    expect(tell).toHaveStyle({ minHeight: '52px' });
    await user.click(tell);
    expect(await form()).toBeInTheDocument();
  });
});

describe('the problems the office has', () => {
  it('are read online, the ones that wait first and the solved ones under their own tab', async () => {
    await seedPhone(SET);
    const asked = serveIssues({ mayRaise: true });
    const user = userEvent.setup();
    open();
    const solved = await screen.findByRole('tab', { name: /সমাধান হয়েছে/ }, { timeout: 5000 });
    await user.click(solved);
    await waitFor(() => expect(asked.list.at(-1)).toMatchObject({ status: 'resolved' }));
    expect(asked.list[0]).toMatchObject({ status: 'open' });
    expect(await screen.findByText('রড কম এসেছে।')).toBeInTheDocument();
  });

  it('opens the one a notice names, without a link to the office’s pages', async () => {
    await seedPhone(SET);
    const asked = serveIssues({ mayRaise: true });
    const user = userEvent.setup();
    open(`?issue=${SOLVED_ISSUE.id}`);
    const detail = await screen.findByRole(
      'dialog',
      { name: 'সমস্যার বিস্তারিত' },
      { timeout: 5000 },
    );
    expect(await within(detail).findByText('পুরো প্রকল্প')).toBeInTheDocument();
    expect(within(detail).queryByRole('link')).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'ছবি যোগ করুন' })).toBeNull();
    await user.click(within(detail).getByRole('button', { name: 'আবার খুলুন' }));
    const ask = await screen.findByRole('alertdialog', { name: 'সমস্যাটি আবার খুলবেন?' });
    await user.type(within(ask).getByRole('textbox'), 'রড এখনো কম');
    await user.click(within(ask).getByRole('button', { name: 'আবার খুলুন' }));
    await waitFor(() =>
      expect(asked.steps).toMatchObject([
        { id: SOLVED_ISSUE.id, step: 'reopen', body: { reason: 'রড এখনো কম' } },
      ]),
    );
    expect(await screen.findByText('সমস্যাটি আবার খোলা হয়েছে।')).toBeInTheDocument();
  });

  it('offers no new problem where the phone holds no right to tell one', async () => {
    await seedPhone();
    serveIssues();
    open();
    expect(await screen.findByRole('tab', { name: /বাকি/ }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'সমস্যা জানান' })).toBeNull();
  });
});
