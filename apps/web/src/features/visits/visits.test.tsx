import type { Me } from '@css/shared/auth';
import type * as Ui from '@/ui';
import type { CameraCaptureProps } from '@/ui';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderInShell, TEST_SESSION_ID } from '../../../test/auth';
import { EMPTY_SNAPSHOT } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import type { SnapshotView } from '../../api/schemas';
import { offlineDb } from '../../offline/db';
import { afterSignIn } from '../../offline/keys';
import { apply, readSecret } from '../../offline/outbox';
import { applySnapshot } from '../../offline/snapshot';
import { queueVisit } from '../../offline/visits-store';
import { VisitFormPage } from './VisitForm';
import { VisitsPage } from './VisitsPage';

// The tree planting volunteer's field visits on the phone: the applications given to them that
// wait for their visit, and the visit itself with its photos, kept without network. Test data only.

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
                capturedAt: '2026-12-22T04:00:00.000Z',
                gps: { lat: 23.81, lng: 90.41, accuracy: 10 },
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
vi.mock('../distribution/row-photo', () => ({
  fromCamera: async () => ({
    blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
    facts: {
      name: 'shot.jpg',
      mime: 'image/jpeg',
      source: 'camera',
      capturedAt: '2026-12-22T04:00:00.000Z',
    },
  }),
  fromGallery: async () => {
    throw new Error('not in these tests');
  },
}));

const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const PROJECT = '01900000-0000-7000-8000-0000000000d1';
const SCHOOL = '01900000-0000-7000-8000-0000000000d2';
const GARDEN = '01900000-0000-7000-8000-0000000000d3';
const VISITED = '01900000-0000-7000-8000-0000000000d4';
const T0 = new Date('2026-12-22T10:00:00Z');

const waiting = (id: string, over: Record<string, unknown> = {}) => ({
  applicationId: id,
  appNo: 'TP-2026-00001',
  status: 'submitted',
  beneficiaryName: 'নমুনা উচ্চ বিদ্যালয়',
  mobile: '01700000001',
  village: 'পূর্বপাড়া',
  kindCode: 'educational_institution',
  requestedUnits: 40,
  revisitComment: null,
  visited: false,
  decides: false,
  ...over,
});

const VISITS = [
  waiting(SCHOOL),
  waiting(GARDEN, {
    appNo: 'TP-2026-00002',
    beneficiaryName: 'রহিম মিয়া',
    village: 'উত্তরপাড়া',
    kindCode: 'personal_garden',
    requestedUnits: 12,
    revisitComment: 'বাগানের জায়গাটা আবার দেখে আসুন।',
  }),
  waiting(VISITED, {
    appNo: 'TP-2026-00003',
    beneficiaryName: 'করিম মিয়া',
    requestedUnits: 30,
    visited: true,
  }),
];

async function seedPhone(applications = VISITS) {
  const view = {
    ...EMPTY_SNAPSHOT,
    visits: [{ projectId: PROJECT, photoSource: 'camera_only', applications }],
  } as unknown as SnapshotView;
  server.use(
    http.get('*/api/v1/sync/snapshot', () => HttpResponse.json({ data: view, meta: {} })),
    http.get('*/api/v1/reference-lists/application_kind_default', () =>
      HttpResponse.json({
        data: [
          {
            code: 'educational_institution',
            label: { bn: 'শিক্ষাপ্রতিষ্ঠান', en: 'Educational institution' },
          },
          { code: 'personal_garden', label: { bn: 'ব্যক্তিগত বাগান', en: 'Personal garden' } },
        ],
        meta: {},
      }),
    ),
  );
  await afterSignIn({ sessionId: TEST_SESSION_ID, userId: ME.id, deviceKey: 'k'.repeat(43) });
  await applySnapshot(view, T0);
}

const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

const openList = () =>
  renderInShell(
    [{ path: 'my-projects/:projectId/visits', element: <VisitsPage /> }],
    `/my-projects/${PROJECT}/visits`,
  );
const openVisit = (id: string) =>
  renderInShell(
    [{ path: 'my-projects/:projectId/visits/:applicationId', element: <VisitFormPage /> }],
    `/my-projects/${PROJECT}/visits/${id}`,
  );

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
  // jsdom makes no address for a photo's preview
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('field visits on the phone', () => {
  it('lists the applications waiting for the visit with their kind, place and saplings asked', async () => {
    await seedPhone();
    offline();
    const { container } = openList();
    expect(await screen.findByRole('heading', { level: 1, name: 'সরেজমিন যাচাই' })).toBeVisible();
    await screen.findByText('নমুনা উচ্চ বিদ্যালয়', {}, { timeout: 5000 });
    expect(
      await screen.findByText('TP-2026-00001 · শিক্ষাপ্রতিষ্ঠান · পূর্বপাড়া'),
    ).toBeInTheDocument();
    expect(screen.getByText('চাওয়া হয়েছে 40টি চারা')).toBeInTheDocument();
    expect(screen.getByText('যাচাই বাকি')).toBeInTheDocument();
    expect(screen.getByText('আবার যাচাই')).toBeInTheDocument();
    expect(screen.getByText('যাচাই হয়েছে')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'যাচাই করুন' })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'দেখুন' })).toHaveAttribute(
      'href',
      `/my-projects/${PROJECT}/visits/${VISITED}`,
    );
    await expectNoAxeViolations(container);
  });

  it('keeps a visit with its saplings and photo on the phone without network', async () => {
    await seedPhone();
    offline();
    const user = userEvent.setup();
    const { container } = openVisit(SCHOOL);
    await screen.findByRole(
      'heading',
      { level: 2, name: 'নমুনা উচ্চ বিদ্যালয়' },
      { timeout: 5000 },
    );
    expect(screen.getByText(/নেটওয়ার্ক নেই/)).toBeInTheDocument();
    expect(screen.getByText('01700000001')).toBeInTheDocument();
    // without the direct decision the visit is a recommendation
    const send = screen.getByRole('button', { name: 'সুপারিশ পাঠান' });

    // nothing is kept without a recommendation, a comment and a photo
    await user.click(send);
    expect(await screen.findByText('একটি সুপারিশ বেছে নিন।')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'অনুমোদনের পরামর্শ' }));
    // the saplings start at what was asked
    const units = screen.getByRole('textbox', { name: /কতটি চারা দেওয়া উচিত/ });
    expect(units).toHaveValue('40');
    await user.clear(units);
    await user.click(send);
    expect(await screen.findByText('1 থেকে 100000-এর মধ্যে চারার সংখ্যা দিন।')).toBeInTheDocument();
    await user.type(units, '35');
    await user.type(screen.getByRole('textbox', { name: /যা দেখলেন/ }), 'মাঠে জায়গা আছে।');
    await user.click(send);
    expect(await screen.findByText('অন্তত একটি ছবি তুলুন।')).toBeInTheDocument();
    expect(await offlineDb().outbox.count()).toBe(0);

    await user.click(screen.getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'নমুনা উচ্চ বিদ্যালয়: যাচাইয়ের ছবি' })).getByRole(
        'button',
      ),
    );
    await user.click(send);
    expect(
      await screen.findByText('এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeInTheDocument();
    // the visit is in, so its form is gone
    expect(screen.queryByRole('button', { name: 'সুপারিশ পাঠান' })).not.toBeInTheDocument();

    const [row] = await offlineDb().outbox.toArray();
    expect([row!.kind, row!.target, row!.state]).toEqual(['site_visit', SCHOOL, 'pending']);
    expect((await readSecret(row!)).payload).toEqual({
      comment: 'মাঠে জায়গা আছে।',
      recommendation: 'approve',
      recommendedUnits: 35,
      photoCount: 1,
    });
    const photos = await offlineDb().photos.toArray();
    expect(photos.map((p) => [p.clientUuid, p.kind, p.entityType])).toEqual([
      [row!.clientUuid, 'visit_photo', 'activity'],
    ]);
    await expectNoAxeViolations(container);
  });

  it("shows the office's reason for another visit, and sends no saplings without an approval", async () => {
    await seedPhone();
    offline();
    const user = userEvent.setup();
    openVisit(GARDEN);
    await screen.findByRole('heading', { level: 2, name: 'রহিম মিয়া' }, { timeout: 5000 });
    expect(screen.getByText('অফিস আবার যাচাই চেয়েছে')).toBeInTheDocument();
    expect(screen.getByText('বাগানের জায়গাটা আবার দেখে আসুন।')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'প্রত্যাখ্যানের পরামর্শ' }));
    expect(screen.queryByRole('textbox', { name: /কতটি চারা/ })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: /যা দেখলেন/ }), 'জায়গা নেই।');
    await user.click(screen.getByRole('button', { name: 'ছবি তুলুন' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'রহিম মিয়া: যাচাইয়ের ছবি' })).getByRole('button'),
    );
    await user.click(screen.getByRole('button', { name: 'সুপারিশ পাঠান' }));
    await screen.findByText('এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।');
    const [row] = await offlineDb().outbox.toArray();
    expect((await readSecret(row!)).payload).toEqual({
      comment: 'জায়গা নেই।',
      recommendation: 'reject',
      photoCount: 1,
    });
  });

  it('names the decision on the button where the visit decides by itself', async () => {
    await seedPhone([waiting(SCHOOL, { decides: true })]);
    offline();
    const user = userEvent.setup();
    openVisit(SCHOOL);
    await screen.findByRole(
      'heading',
      { level: 2, name: 'নমুনা উচ্চ বিদ্যালয়' },
      { timeout: 5000 },
    );
    expect(screen.getByText(/সরাসরি সিদ্ধান্তের অনুমতি আপনার আছে/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'অনুমোদনের পরামর্শ' }));
    expect(screen.getByRole('button', { name: 'অনুমোদন করুন' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'প্রত্যাখ্যানের পরামর্শ' }));
    expect(screen.getByRole('button', { name: 'বাতিল করুন' })).toBeInTheDocument();
    // another visit asked of themselves stays a recommendation
    await user.click(screen.getByRole('radio', { name: 'আবার যেতে হবে' }));
    expect(screen.getByRole('button', { name: 'সুপারিশ পাঠান' })).toBeInTheDocument();
  });

  it("stands for the visit only until a pull after it is sent, so the office's request for another shows", async () => {
    await seedPhone([waiting(SCHOOL)]);
    offline();
    const clientUuid = await queueVisit({
      projectId: PROJECT,
      applicationId: SCHOOL,
      comment: 'মাঠে জায়গা আছে।',
      recommendation: 'approve',
      recommendedUnits: 40,
      photos: [
        {
          blob: new Blob([new Uint8Array(64)], { type: 'image/jpeg' }),
          facts: { name: 'shot.jpg', mime: 'image/jpeg', source: 'camera' },
        },
      ],
      now: T0,
    });
    // the server took the visit after the last pull: the phone still stands for it
    await apply([clientUuid], { type: 'flush', at: T0 });
    await apply([clientUuid], {
      type: 'result',
      at: new Date(T0.getTime() + 60_000),
      result: 'synced',
      serverId: '01900000-0000-7000-8000-0000000000d9',
    });
    const first = openVisit(SCHOOL);
    await screen.findByRole(
      'heading',
      { level: 2, name: 'নমুনা উচ্চ বিদ্যালয়' },
      { timeout: 5000 },
    );
    expect(screen.queryByRole('button', { name: 'সুপারিশ পাঠান' })).not.toBeInTheDocument();
    first.unmount();
    // a later pull: the office asked for another visit, and the server's word stands
    const asked = waiting(SCHOOL, { revisitComment: 'মাঠটা আবার দেখে আসুন।' });
    await applySnapshot(
      {
        ...EMPTY_SNAPSHOT,
        visits: [{ projectId: PROJECT, photoSource: 'camera_only', applications: [asked] }],
      } as unknown as SnapshotView,
      new Date(T0.getTime() + 120_000),
    );
    openVisit(SCHOOL);
    expect(await screen.findByText('অফিস আবার যাচাই চেয়েছে')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'সুপারিশ পাঠান' })).toBeInTheDocument();
  }, 20_000);

  it('offers no new visit once the server holds one', async () => {
    await seedPhone();
    offline();
    openVisit(VISITED);
    await screen.findByRole('heading', { level: 2, name: 'করিম মিয়া' }, { timeout: 5000 });
    expect(screen.getByText('আপনার যাচাই পৌঁছেছে। এখন সিদ্ধান্ত অফিসের।')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'সুপারিশ পাঠান' })).not.toBeInTheDocument();
  });
});
