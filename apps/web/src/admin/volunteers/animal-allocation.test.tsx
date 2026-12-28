import type { Me } from '@css/shared/auth';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { AnimalAllocation } from './AnimalAllocation';

// The animals of a Qurbani session on a volunteer's profile: the ones held, more given with the
// spot that starts from the volunteer's own area, the server's refusal of a fifth goat shown, a
// cow with free shares named, and an allocation cancelled with a reason. Made-up people only.
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PROJECT = '01900000-0000-7000-8000-0000000000d1';
const USER = '01900000-0000-7000-8000-0000000000e1';
const id = (n: number) => `01900000-0000-7000-8000-0000000006${String(n).padStart(2, '0')}`;
const AREA = { divisionId: id(91), districtId: id(92), upazilaId: id(93), unionId: id(94) };

const animal = (n: number, type: 'cow' | 'goat', over: object = {}) => ({
  id: id(n),
  projectId: PROJECT,
  type,
  number: n,
  totalShares: type === 'cow' ? 7 : 1,
  taken: type === 'cow' ? 7 : 1,
  free: 0,
  full: true,
  state: 'imported',
  volunteer: null,
  spot: null,
  shares: [],
  photos: [],
  messages: [],
  ...over,
});
const HELD = [
  animal(1, 'cow', {
    state: 'notified',
    volunteer: { id: USER, name: 'হাসান আলী', mobile: null },
    spot: {
      district: { id: id(92), nameBn: 'ঢাকা', nameEn: 'Dhaka' },
      upazila: { id: id(93), nameBn: 'সাভার', nameEn: 'Savar' },
      union: { id: id(94), nameBn: 'আশুলিয়া', nameEn: 'Ashulia' },
    },
  }),
];
const FREE = [animal(2, 'cow', { taken: 4, free: 3, full: false }), animal(3, 'goat')];

let given: unknown[];
let cancelled: { id: string; body: unknown }[];

beforeEach(() => {
  resetClientForTests();
  given = [];
  cancelled = [];
  server.use(
    http.get(`*/api/v1/projects/${PROJECT}/volunteers/${USER}/animals`, () =>
      HttpResponse.json({ data: HELD, meta: {} }),
    ),
    http.get(`*/api/v1/projects/${PROJECT}/animals`, () =>
      HttpResponse.json({
        data: FREE,
        meta: { nextCursor: null, prevCursor: null, total: FREE.length },
      }),
    ),
    http.get('*/api/v1/locations', () => HttpResponse.json({ data: [], meta: {} })),
    http.post('*/api/v1/animals/:animalId/deallocate', async ({ request, params }) => {
      cancelled.push({ id: String(params.animalId), body: await request.json() });
      return HttpResponse.json({ data: { ...HELD[0], volunteer: null }, meta: {} });
    }),
  );
});

const open = async () => {
  refreshAs(RPM);
  renderApp(
    <AnimalAllocation
      projectId={PROJECT}
      projectName="কুরবানি 2027"
      userId={USER}
      volunteerName="হাসান আলী"
      area={AREA}
      mayDeallocate
    />,
  );
  await screen.findByText('গরু-1');
};

describe('AnimalAllocation', () => {
  it('lists the animals the volunteer holds with their spot and step', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'পশু বরাদ্দ: কুরবানি 2027' })).toBeInTheDocument();
    expect(screen.getByText('1টি গরু, 0টি ছাগল')).toBeInTheDocument();
    expect(screen.getByText('আশুলিয়া, সাভার, ঢাকা')).toBeInTheDocument();
    expect(screen.getByText('আগাম বার্তা গেছে')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'পশুর ট্যাবে দেখুন' })).toHaveAttribute(
      'href',
      `/admin/projects/${PROJECT}/animals?volunteerId=${USER}`,
    );
  });

  it('gives the ticked animals with the spot of the volunteer’s own area and names a cow with free shares', async () => {
    server.use(
      http.put(`*/api/v1/projects/${PROJECT}/volunteers/${USER}/animals`, async ({ request }) => {
        given.push(await request.json());
        return HttpResponse.json({
          data: {
            animals: FREE,
            warnings: [{ animalId: id(2), type: 'cow', number: 2, free: 3 }],
          },
          meta: {},
        });
      }),
    );
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'পশু বরাদ্দ' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'হাসান আলী-কে পশু দিন' }));
    expect(await dialog.findByText('4/7 ভাগ, 3টি খালি')).toBeInTheDocument();
    await user.click(within(dialog.getByRole('row', { name: /গরু-2/ })).getByRole('checkbox'));
    await user.click(within(dialog.getByRole('row', { name: /ছাগল-3/ })).getByRole('checkbox'));
    await user.click(dialog.getByRole('button', { name: 'বরাদ্দ করুন' }));
    expect(
      await screen.findByText('গরু-2, ছাগল-3 দেওয়া হয়েছে। খালি ভাগ রয়ে গেছে: গরু-2-এ 3টি।'),
    ).toBeInTheDocument();
    expect(given).toEqual([
      {
        animalIds: [id(2), id(3)],
        spot: { districtId: id(92), upazilaId: id(93), unionId: id(94) },
      },
    ]);
  });

  it('asks for the whole spot when a level of it is left empty, and sends nothing', async () => {
    let puts = 0;
    server.use(
      http.put(`*/api/v1/projects/${PROJECT}/volunteers/${USER}/animals`, () => {
        puts += 1;
        return HttpResponse.json({ data: { animals: [], warnings: [] }, meta: {} });
      }),
    );
    const user = userEvent.setup();
    refreshAs(RPM);
    renderApp(
      <AnimalAllocation
        projectId={PROJECT}
        projectName="কুরবানি 2027"
        userId={USER}
        volunteerName="হাসান আলী"
        area={{ ...AREA, upazilaId: '', unionId: '' }}
        mayDeallocate
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'পশু বরাদ্দ' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'হাসান আলী-কে পশু দিন' }));
    await user.click(
      within(await dialog.findByRole('row', { name: /ছাগল-3/ })).getByRole('checkbox'),
    );
    await user.click(dialog.getByRole('button', { name: 'বরাদ্দ করুন' }));
    expect(await dialog.findByText('জেলা, উপজেলা ও ইউনিয়ন বাছাই করুন')).toBeInTheDocument();
    expect(puts).toBe(0);
  });

  it('shows the server’s refusal of a fifth goat and keeps the dialog open', async () => {
    server.use(
      http.put(`*/api/v1/projects/${PROJECT}/volunteers/${USER}/animals`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'qurbani.goat_limit',
              messageKey: 'errors.qurbani.goat_limit',
              message: 'একজন স্বেচ্ছাসেবক সর্বোচ্চ 4টি ছাগল নিতে পারেন।',
              requestId: 'req_x',
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'পশু বরাদ্দ' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'হাসান আলী-কে পশু দিন' }));
    await user.click(
      within(await dialog.findByRole('row', { name: /ছাগল-3/ })).getByRole('checkbox'),
    );
    await user.click(dialog.getByRole('button', { name: 'বরাদ্দ করুন' }));
    expect(
      await dialog.findByText('একজন স্বেচ্ছাসেবক সর্বোচ্চ 4টি ছাগল নিতে পারেন।'),
    ).toBeInTheDocument();
  });

  it('cancels an allocation with a reason', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'বরাদ্দ বাতিল করুন' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'গরু-1: বরাদ্দ বাতিল' }));
    await user.type(dialog.getByRole('textbox'), 'অন্য এলাকায় চলে গেছেন');
    await user.click(dialog.getByRole('button', { name: 'বরাদ্দ বাতিল করুন' }));
    await waitFor(() =>
      expect(cancelled).toEqual([{ id: id(1), body: { reason: 'অন্য এলাকায় চলে গেছেন' } }]),
    );
    expect(await screen.findByText('গরু-1-এর বরাদ্দ বাতিল হয়েছে।')).toBeInTheDocument();
  });
});
