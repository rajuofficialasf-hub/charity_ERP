import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { stubScreen } from '../../../test/match-media';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { StaffPage } from './StaffPage';
import { StaffProfilePage } from './StaffProfilePage';

// The officials' directory, the new official, the set-password link and the profile edit.
// Test data only.
const HEAD: Me = { ...ME, roles: ['department_head'] };
const PM: Me = { ...ME, roles: ['program_manager'] };
const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_general'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const MONITORING: Me = { ...ME, roles: ['monitoring_team'] };

const AREA_ID = '01900000-0000-7000-8000-0000000000a1';
/** An extra area of the official as the API lists it. */
const extraArea = (over: Record<string, unknown> = {}) => ({
  id: AREA_ID,
  wholeCountry: false,
  location: {
    id: '01900000-0000-7000-8000-0000000000a2',
    level: 'division',
    name: { bn: 'বরিশাল', en: 'Barishal' },
  },
  reason: 'বন্যার ত্রাণের প্রস্তুতি',
  grantedAt: '2026-11-20T04:00:00.000Z',
  grantedBy: { id: '01900000-0000-7000-8000-0000000000a3', displayName: 'ডিপার্টমেন্ট প্রধান' },
  endedAt: null,
  endedBy: null,
  endReason: null,
  ...over,
});
let extraRows: Record<string, unknown>[];
/** The roles of the official as the history answers them, and the role changes sent. */
let roleRows: Record<string, unknown>[];
let roleAnswer: number;
let roleChanges: { body: unknown; ifMatch: string | null }[];
const HEAD_USER = {
  id: '01900000-0000-7000-8000-0000000000a3',
  displayName: 'ডিপার্টমেন্ট প্রধান',
};
let extraAnswer: number;
let extraReads: number;
let extraWrites: { path: string; body: unknown }[];

const PROGRAM = {
  id: '01900000-0000-7000-8000-0000000000c1',
  code: 'HUM',
  name: { bn: 'মানবিক সহায়তা', en: 'Humanitarian' },
  pmUserId: null,
  pmName: null,
  active: true,
};
const DIVISION = { id: '01900000-0000-7000-8000-0000000000d1', name: { bn: 'ঢাকা', en: 'Dhaka' } };
const official = (over: Record<string, unknown> = {}) => ({
  id: '01900000-0000-7000-8000-0000000000e1',
  displayName: 'আরপিএম ঢাকা',
  kind: 'staff',
  state: 'active',
  designation: 'Regional Program Manager',
  roles: ['regional_program_manager'],
  jobId: 'CSS-201',
  affiliation: 'department',
  affiliationUnit: null,
  homeProgramId: PROGRAM.id,
  supervisorUserId: null,
  awaitingPassword: false,
  ...over,
});
const WAITING = official({
  id: '01900000-0000-7000-8000-0000000000e2',
  displayName: 'নতুন কর্মকর্তা',
  jobId: 'CSS-310',
  state: 'pending',
  designation: 'Project Executive',
  roles: ['project_executive'],
  awaitingPassword: true,
});
const PARTNER = official({
  id: '01900000-0000-7000-8000-0000000000e3',
  displayName: 'সহযোগী প্রতিনিধি',
  jobId: 'PRT-01',
  affiliation: 'external',
  affiliationUnit: 'সহযোগী সংস্থা',
});
const ISSUED = {
  userId: WAITING.id,
  link: 'http://127.0.0.1:3000/invite#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  expiresAt: '2026-10-20T06:00:00Z',
  emailed: false,
};

let listQueries: URLSearchParams[];
let created: unknown[];
let renewed: unknown[];
let profiles: { body: unknown; ifMatch: string | null }[];

const PHOTO = '01900000-0000-7000-8000-0000000000f1';
const WORK_PROJECT = '01900000-0000-7000-8000-0000000000f2';
let workAnswer: 'list' | 'not_found' = 'list';
let workReads = 0;

function serve() {
  listQueries = [];
  created = [];
  renewed = [];
  profiles = [];
  workAnswer = 'list';
  workReads = 0;
  extraRows = [];
  extraAnswer = 200;
  roleRows = [
    {
      id: '01900000-0000-7000-8000-0000000000b8',
      roleKey: 'regional_program_manager',
      name: { bn: 'রিজিওনাল প্রোগ্রাম ম্যানেজার', en: 'Regional Program Manager' },
      grantedAt: '2026-11-01T04:00:00.000Z',
      grantedBy: HEAD_USER,
      revokedAt: null,
      revokedBy: null,
    },
    {
      id: '01900000-0000-7000-8000-0000000000b9',
      roleKey: 'project_executive',
      name: { bn: 'প্রজেক্ট এক্সিকিউটিভ', en: 'Project Executive' },
      grantedAt: '2026-10-01T04:00:00.000Z',
      // the seed gave it: the system, not a person
      grantedBy: null,
      revokedAt: '2026-11-01T04:00:00.000Z',
      revokedBy: HEAD_USER,
    },
  ];
  roleAnswer = 200;
  roleChanges = [];
  extraReads = 0;
  extraWrites = [];
  server.use(
    http.get('*/api/v1/users/:userId/roles', () =>
      roleAnswer === 200
        ? HttpResponse.json({ data: roleRows, meta: {} })
        : HttpResponse.json(
            { error: { code: 'permission.not_found', message: 'Not found.', requestId: 'r' } },
            { status: roleAnswer },
          ),
    ),
    http.post('*/api/v1/users/:userId/role', async ({ request }) => {
      roleChanges.push({ body: await request.json(), ifMatch: request.headers.get('if-match') });
      return HttpResponse.json(
        { data: { ...official({ roles: ['project_executive'] }), isSystemOwner: false }, meta: {} },
        { headers: { ETag: '"u2"' } },
      );
    }),
    http.get('*/api/v1/users/:userId/extra-areas', () => {
      extraReads += 1;
      if (extraAnswer !== 200)
        return HttpResponse.json(
          { error: { code: 'permission.not_found', message: 'Not found.', requestId: 'r' } },
          { status: extraAnswer },
        );
      return HttpResponse.json({ data: extraRows, meta: {} });
    }),
    http.post('*/api/v1/users/:userId/extra-areas', async ({ request }) => {
      const body = (await request.json()) as { wholeCountry: boolean };
      extraWrites.push({ path: 'give', body });
      extraRows = [
        extraArea({
          id: '01900000-0000-7000-8000-0000000000a9',
          ...(body.wholeCountry
            ? { wholeCountry: true, location: null }
            : { location: { ...DIVISION, level: 'division' } }),
        }),
        ...extraRows,
      ];
      return HttpResponse.json({ data: extraRows, meta: {} }, { status: 201 });
    }),
    http.post('*/api/v1/users/:userId/extra-areas/:areaId/end', async ({ request, params }) => {
      extraWrites.push({ path: `end:${String(params.areaId)}`, body: await request.json() });
      extraRows = extraRows.map((r) =>
        r.id === params.areaId
          ? {
              ...r,
              endedAt: '2026-11-22T04:00:00.000Z',
              endedBy: { id: ME.id, displayName: 'আমি' },
              endReason: 'কাজ শেষ',
            }
          : r,
      );
      return HttpResponse.json({ data: extraRows, meta: {} });
    }),
    http.get(`*/api/v1/files/${PHOTO}/content`, () =>
      HttpResponse.arrayBuffer(new Uint8Array([137, 80, 78, 71]).buffer, {
        headers: { 'Content-Type': 'image/png' },
      }),
    ),
    http.get('*/api/v1/users/:userId/projects-work', () => {
      workReads += 1;
      if (workAnswer === 'not_found')
        return HttpResponse.json(
          { error: { code: 'permission.not_found', message: 'Not found.', requestId: 'r' } },
          { status: 404 },
        );
      return HttpResponse.json({
        data: {
          everyProject: false,
          years: [
            {
              year: 2026,
              projects: [
                {
                  id: WORK_PROJECT,
                  code: 'WC26',
                  name: { bn: 'শীতবস্ত্র ২০২৬', en: 'Winter clothing 2026' },
                  year: 2026,
                  status: 'active',
                  program: { id: PROGRAM.id, name: PROGRAM.name },
                  applyFrom: null,
                  applyTo: null,
                  roles: [
                    {
                      key: 'regional_program_manager',
                      name: { bn: 'রিজিওনাল প্রোগ্রাম ম্যানেজার', en: 'Regional Program Manager' },
                    },
                  ],
                  areas: [{ id: DIVISION.id, name: DIVISION.name }],
                  wholeProject: false,
                  figures: {
                    area: {
                      received: 120,
                      waiting: 3,
                      approved: 80,
                      rejected: 1,
                      waitlisted: 2,
                      volunteers: 12,
                    },
                    mine: {
                      reviewed: 5,
                      approved: 80,
                      rejected: 1,
                      waitlisted: 0,
                      medianDays: 2.5,
                    },
                  },
                },
              ],
            },
          ],
        },
        meta: { requestId: 'r' },
      });
    }),
    http.get('*/api/v1/programs', () => HttpResponse.json({ data: [PROGRAM], meta: {} })),
    http.get('*/api/v1/roles', () =>
      HttpResponse.json({
        data: [
          {
            key: 'department_head',
            name: { bn: 'ডিপার্টমেন্ট হেড', en: 'Department Head' },
            kind: 'official',
            globalScope: true,
          },
          {
            key: 'project_executive',
            name: { bn: 'প্রজেক্ট এক্সিকিউটিভ', en: 'Project Executive' },
            kind: 'official',
            globalScope: false,
          },
          {
            key: 'regional_program_manager',
            name: { bn: 'রিজিওনাল প্রোগ্রাম ম্যানেজার', en: 'Regional Program Manager' },
            kind: 'official',
            globalScope: false,
          },
          {
            key: 'volunteer_general',
            name: { bn: 'জেনারেল স্বেচ্ছাসেবক', en: 'General Volunteer' },
            kind: 'volunteer',
            globalScope: false,
          },
        ],
        meta: {},
      }),
    ),
    http.get('*/api/v1/locations', () => HttpResponse.json({ data: [DIVISION], meta: {} })),
    http.get('*/api/v1/users', ({ request }) => {
      const params = new URL(request.url).searchParams;
      listQueries.push(params);
      const rows = params.get('affiliation') === 'external' ? [PARTNER] : [official(), WAITING];
      return HttpResponse.json({ data: rows, meta: { nextCursor: null } });
    }),
    http.get('*/api/v1/users/:id', ({ params }) =>
      HttpResponse.json({
        data: {
          ...(params.id === WAITING.id ? WAITING : official()),
          mobile: '01711000201',
          email: 'rpm.dhaka@example.org',
          lastLoginAt: '2026-10-18T04:00:00.000Z',
          isSystemOwner: false,
        },
        meta: { etag: '"u1"' },
      }),
    ),
    http.get('*/api/v1/users/:id/sessions', () => HttpResponse.json({ data: [], meta: {} })),
    http.post('*/api/v1/users', async ({ request }) => {
      const body = (await request.json()) as { jobId: string };
      created.push(body);
      if (body.jobId === 'TAKEN-1')
        return HttpResponse.json(
          {
            error: {
              code: 'user.job_id_taken',
              messageKey: 'errors.user.job_id_taken',
              message: 'এই Job ID অন্য একটি অ্যাকাউন্টে আছে।',
              requestId: 'req_x',
            },
          },
          { status: 409 },
        );
      return HttpResponse.json({ data: ISSUED, meta: {} }, { status: 201 });
    }),
    http.post('*/api/v1/users/:id/invitation', async ({ request }) => {
      renewed.push(await request.json());
      return HttpResponse.json({ data: { ...ISSUED, emailed: true }, meta: {} }, { status: 201 });
    }),
    http.put('*/api/v1/users/:id/profile', async ({ request }) => {
      profiles.push({ body: await request.json(), ifMatch: request.headers.get('if-match') });
      return HttpResponse.json({ data: official({ designation: 'Senior RPM' }), meta: {} });
    }),
  );
}

const open = () => renderApp(<StaffPage />, 'bn', { path: '/admin/staff' });

beforeEach(() => {
  resetClientForTests();
});

describe('the officials page', () => {
  it('lists the department staff with job ID and state, without accessibility violations', async () => {
    refreshAs(HEAD);
    serve();
    const { container } = open();
    expect(await screen.findByRole('heading', { level: 1, name: 'কর্মী' })).toBeInTheDocument();
    expect(screen.getByText('মানবসম্পদ')).toBeInTheDocument();
    expect(screen.getByText(/কর্মীদের প্রোফাইল, ভূমিকা ও প্রোগ্রাম দেখুন/)).toBeInTheDocument();
    expect((await screen.findAllByText('CSS-201')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('পাসওয়ার্ডের অপেক্ষায়').length).toBeGreaterThan(0);
    expect(listQueries[0]!.get('kind')).toBe('staff');
    expect(listQueries[0]!.get('affiliation')).toBe('department');
    await expectNoAxeViolations(container);
  });

  it('keeps outside partners in their own tab', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    await screen.findAllByText('CSS-201');
    await user.click(screen.getByRole('tab', { name: 'বাইরের সহযোগী' }));
    expect((await screen.findAllByText('সহযোগী সংস্থা')).length).toBeGreaterThan(0);
    expect(listQueries.at(-1)!.get('affiliation')).toBe('external');
    expect(screen.queryByText('CSS-201')).not.toBeInTheDocument();
  });

  it('offers the new official and the edits only to the global roles', async () => {
    refreshAs(PM);
    serve();
    open();
    await screen.findAllByText('CSS-201');
    expect(screen.queryByRole('button', { name: 'নতুন অফিসিয়াল' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /প্রোফাইল সম্পাদনা/ })).not.toBeInTheDocument();
  });

  it('creates an official and shows the link to copy once', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    // after the setup, which gives the page a clipboard of its own
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), 'css-311');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নতুন কর্মকর্তা');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'Project Executive');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'New@Example.org');
    // each step shows its own two buttons: cancel and next first, back and create after
    expect(within(dialog).getByRole('button', { name: 'বাতিল' })).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'অ্যাকাউন্ট তৈরি করুন' }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await waitFor(() =>
      expect(within(dialog).queryByRole('button', { name: 'পরের ধাপ' })).not.toBeInTheDocument(),
    );
    expect(within(dialog).queryByRole('button', { name: 'বাতিল' })).not.toBeInTheDocument();
    // an official's area comes from the projects: the account asks for a program and no area
    expect(within(dialog).getByRole('combobox', { name: /প্রোগ্রাম/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox', { name: /অঞ্চল/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /ভূমিকা/ }));
    // the Department Head role is an Admin's to give: the Head is not offered it
    expect(screen.queryByRole('option', { name: 'ডিপার্টমেন্ট হেড' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    await user.click(within(dialog).getByRole('button', { name: 'অ্যাকাউন্ট তৈরি করুন' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({
      jobId: 'css-311',
      email: 'new@example.org',
      mobile: null,
      roleKey: 'project_executive',
      affiliation: 'department',
      affiliationUnit: null,
      homeProgramId: null,
      supervisorUserId: null,
    });
    expect(created[0]).not.toHaveProperty('homeDivisionId');
    const linkDialog = await screen.findByRole('dialog', { name: /পাসওয়ার্ড লিঙ্ক/ });
    expect(within(linkDialog).getByText(/ইমেইল পাঠানো যায়নি/)).toBeInTheDocument();
    expect(within(linkDialog).getByRole('textbox', { name: /লিঙ্ক/ })).toHaveValue(ISSUED.link);
    await user.click(within(linkDialog).getByRole('button', { name: 'লিঙ্ক কপি করুন' }));
    expect(writeText).toHaveBeenCalledWith(ISSUED.link);
    expect(await within(linkDialog).findByText('লিঙ্ক কপি হয়েছে।')).toBeInTheDocument();
  }, 15_000);

  it('says at the first step that another official holds the Job ID', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), 'css-310');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নতুন কর্মকর্তা');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'Project Executive');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'new@example.org');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    expect(
      await within(dialog).findByText('এই Job ID অন্য একটি অ্যাকাউন্টে আছে।'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'পরের ধাপ' })).toBeInTheDocument();
    expect(listQueries.at(-1)?.get('q')).toBe('css-310');
  });

  it('shows the server message when the job ID is taken', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), 'TAKEN-1');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নাম');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'পদ');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'x@example.org');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ভূমিকা/ }));
    await user.click(screen.getByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    await user.click(within(dialog).getByRole('button', { name: 'অ্যাকাউন্ট তৈরি করুন' }));
    expect(
      await within(dialog).findByText('এই Job ID অন্য একটি অ্যাকাউন্টে আছে।'),
    ).toBeInTheDocument();
  }, 15_000);

  it('asks the unit of an outside partner', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), 'PRT-1');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নাম');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'পদ');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'p@example.org');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    expect(within(dialog).queryByRole('textbox', { name: /প্রতিষ্ঠানের নাম/ })).toBeNull();
    await user.click(within(dialog).getByRole('combobox', { name: /ভূমিকা/ }));
    await user.click(screen.getByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    const create = within(dialog).getByRole('button', { name: 'অ্যাকাউন্ট তৈরি করুন' });
    expect(create).toBeEnabled();
    await user.click(within(dialog).getByRole('radio', { name: 'বাইরের সহযোগী' }));
    // a partner's organisation must be named before the account is made
    expect(create).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /প্রতিষ্ঠানের নাম/ }),
      ' সহযোগী সংস্থা ',
    );
    expect(create).toBeEnabled();
    await user.click(create);
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toEqual({
      jobId: 'PRT-1',
      displayName: 'নাম',
      designation: 'পদ',
      affiliation: 'external',
      affiliationUnit: 'সহযোগী সংস্থা',
      homeProgramId: null,
      supervisorUserId: null,
      email: 'p@example.org',
      mobile: null,
      roleKey: 'project_executive',
      language: 'bn',
    });
  }, 15_000);

  it('checks the first step before the second opens', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    for (const name of [/^Job ID/, /^নাম/, /^পদবি/, /^ইমেইল/])
      expect(within(dialog).getByRole('textbox', { name })).toHaveAccessibleDescription(
        'এই ঘরটি পূরণ করুন।',
      );
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), '01711000201');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নাম');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'পদ');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'not-an-email');
    await user.type(within(dialog).getByRole('textbox', { name: /^মোবাইল/ }), '0123');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    expect(within(dialog).getByRole('textbox', { name: /^Job ID/ })).toHaveAccessibleDescription(
      'Job ID মোবাইল নম্বর হতে পারবে না।',
    );
    expect(within(dialog).getByRole('textbox', { name: /^নাম/ })).not.toHaveAccessibleDescription(
      'এই ঘরটি পূরণ করুন।',
    );
    expect(within(dialog).getByRole('textbox', { name: /^ইমেইল/ })).toHaveAccessibleDescription(
      'এই ঘরটি পূরণ করুন।',
    );
    expect(within(dialog).getByRole('textbox', { name: /^মোবাইল/ })).toHaveAccessibleDescription(
      'মোবাইল নম্বর 01 দিয়ে শুরু হওয়া 11 অঙ্কের হতে হবে।',
    );
    expect(within(dialog).getByRole('button', { name: 'পরের ধাপ' })).toBeInTheDocument();
    expect(created).toHaveLength(0);
  }, 15_000);

  it('opens the first step again with the message under a field it refused', async () => {
    refreshAs(HEAD);
    serve();
    server.use(
      http.post('*/api/v1/users', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation.failed',
              message: 'কিছু তথ্য সঠিক নয়।',
              requestId: 'req_x',
              details: [
                { path: 'email', code: 'user.email_taken', message: 'এই ইমেইল আগে থেকেই আছে।' },
              ],
            },
          },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'নতুন অফিসিয়াল' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Job ID/ }), 'CSS-311');
    await user.type(within(dialog).getByRole('textbox', { name: /^নাম/ }), 'নাম');
    await user.type(within(dialog).getByRole('textbox', { name: /^পদবি/ }), 'পদ');
    await user.type(within(dialog).getByRole('textbox', { name: /^ইমেইল/ }), 'x@example.org');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(within(dialog).getByRole('combobox', { name: /ভূমিকা/ }));
    await user.click(screen.getByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    await user.click(within(dialog).getByRole('button', { name: 'অ্যাকাউন্ট তৈরি করুন' }));
    const email = await within(dialog).findByRole('textbox', { name: /^ইমেইল/ });
    await waitFor(() => expect(email).toHaveAccessibleDescription('এই ইমেইল আগে থেকেই আছে।'));
    expect(within(dialog).getByRole('button', { name: 'পরের ধাপ' })).toBeInTheDocument();
  }, 15_000);

  it('sends a new link to a corrected email', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    const [renew] = await screen.findAllByRole('button', {
      name: 'নতুন কর্মকর্তা-এর জন্য নতুন পাসওয়ার্ড লিঙ্ক',
    });
    await user.click(renew!);
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByRole('textbox', { name: /সংশোধিত ইমেইল/ }),
      'Right@Example.org',
    );
    await user.click(within(dialog).getByRole('button', { name: 'নতুন লিঙ্ক পাঠান' }));
    await waitFor(() => expect(renewed).toEqual([{ email: 'right@example.org' }]));
    expect(await screen.findByText(/লিঙ্কটি ইমেইলে পাঠানো হয়েছে/)).toBeInTheDocument();
  });

  it('sends a new link to the email already given when none is written, and shows a refusal', async () => {
    refreshAs(HEAD);
    serve();
    let refuse = true;
    server.use(
      http.post('*/api/v1/users/:id/invitation', async ({ request }) => {
        renewed.push(await request.json());
        if (refuse)
          return HttpResponse.json(
            {
              error: {
                code: 'user.password_already_set',
                message: 'এই অফিসিয়াল আগেই পাসওয়ার্ড দিয়েছেন।',
                requestId: 'req_x',
              },
            },
            { status: 409 },
          );
        return HttpResponse.json({ data: ISSUED, meta: {} }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    open();
    const [renew] = await screen.findAllByRole('button', {
      name: 'নতুন কর্মকর্তা-এর জন্য নতুন পাসওয়ার্ড লিঙ্ক',
    });
    await user.click(renew!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /সংশোধিত ইমেইল/ }), '   ');
    await user.click(within(dialog).getByRole('button', { name: 'নতুন লিঙ্ক পাঠান' }));
    expect(
      await within(dialog).findByText('এই অফিসিয়াল আগেই পাসওয়ার্ড দিয়েছেন।'),
    ).toBeInTheDocument();
    refuse = false;
    await user.click(within(dialog).getByRole('button', { name: 'নতুন লিঙ্ক পাঠান' }));
    expect(await screen.findByRole('dialog', { name: /পাসওয়ার্ড লিঙ্ক/ })).toBeInTheDocument();
    expect(renewed).toEqual([{}, {}]);
  });

  it('saves a profile with the version read when it opened', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    open();
    const [edit] = await screen.findAllByRole('button', {
      name: 'আরপিএম ঢাকা-এর প্রোফাইল সম্পাদনা',
    });
    await user.click(edit!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('textbox', { name: /^ইমেইল/ })).toBeNull();
    const designation = within(dialog).getByRole('textbox', { name: /^পদবি/ });
    await user.clear(designation);
    await user.type(designation, 'Senior RPM');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(within(dialog).getByRole('button', { name: 'সংরক্ষণ' }));
    await waitFor(() => expect(profiles).toHaveLength(1));
    expect(profiles[0]).toEqual({
      ifMatch: '"u1"',
      body: {
        jobId: 'CSS-201',
        displayName: 'আরপিএম ঢাকা',
        designation: 'Senior RPM',
        affiliation: 'department',
        affiliationUnit: null,
        homeProgramId: PROGRAM.id,
        supervisorUserId: null,
      },
    });
    expect(await screen.findByText('আরপিএম ঢাকা-এর প্রোফাইল সংরক্ষিত হয়েছে।')).toBeInTheDocument();
  });

  it('fills the edit from the stored record and keeps the supervisor whose name did not load', async () => {
    refreshAs(HEAD);
    serve();
    const SUPERVISOR = '01900000-0000-7000-8000-0000000000f1';
    server.use(
      http.get('*/api/v1/users/:id', ({ params }) =>
        params.id === SUPERVISOR
          ? HttpResponse.json(
              { error: { code: 'server.internal', message: 'x', requestId: 'r' } },
              { status: 500 },
            )
          : HttpResponse.json({
              data: official({ designation: 'Stored designation', supervisorUserId: SUPERVISOR }),
              meta: { etag: '"u2"' },
            }),
      ),
    );
    const user = userEvent.setup();
    open();
    const [edit] = await screen.findAllByRole('button', {
      name: 'আরপিএম ঢাকা-এর প্রোফাইল সম্পাদনা',
    });
    await user.click(edit!);
    const dialog = await screen.findByRole('dialog');
    // the list row says Regional Program Manager; the form shows what is stored now
    expect(await within(dialog).findByRole('textbox', { name: /^পদবি/ })).toHaveValue(
      'Stored designation',
    );
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(within(dialog).getByRole('button', { name: 'সংরক্ষণ' }));
    await waitFor(() => expect(profiles).toHaveLength(1));
    expect(profiles[0]).toMatchObject({
      ifMatch: '"u2"',
      body: { supervisorUserId: SUPERVISOR, designation: 'Stored designation' },
    });
  }, 15_000);

  it('reads the stored profile again when someone else saved it meanwhile', async () => {
    refreshAs(HEAD);
    serve();
    let reads = 0;
    server.use(
      http.get('*/api/v1/users/:id', () => {
        reads += 1;
        return HttpResponse.json({
          data: official({ designation: reads === 1 ? 'Old' : 'Changed by another admin' }),
          meta: { etag: `"r${reads}"` },
        });
      }),
      http.put('*/api/v1/users/:id/profile', () =>
        HttpResponse.json(
          {
            error: {
              code: 'conflict.version',
              message: 'অন্য কেউ এর মধ্যে পরিবর্তন করেছেন।',
              requestId: 'req_x',
            },
          },
          { status: 412 },
        ),
      ),
    );
    const user = userEvent.setup();
    open();
    const [edit] = await screen.findAllByRole('button', {
      name: 'আরপিএম ঢাকা-এর প্রোফাইল সম্পাদনা',
    });
    await user.click(edit!);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('Old');
    await user.click(within(dialog).getByRole('button', { name: 'পরের ধাপ' }));
    await user.click(within(dialog).getByRole('button', { name: 'সংরক্ষণ' }));
    expect(
      await screen.findByText(/এর মধ্যে অন্য কেউ এই প্রোফাইল সংরক্ষণ করেছেন/),
    ).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Changed by another admin')).toBeInTheDocument();
  }, 15_000);

  it('says when copying is not possible here', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    open();
    const [renew] = await screen.findAllByRole('button', {
      name: 'নতুন কর্মকর্তা-এর জন্য নতুন পাসওয়ার্ড লিঙ্ক',
    });
    await user.click(renew!);
    await user.click(await screen.findByRole('button', { name: 'নতুন লিঙ্ক পাঠান' }));
    await user.click(await screen.findByRole('button', { name: 'লিঙ্ক কপি করুন' }));
    expect(await screen.findByText(/এখানে কপি করা গেল না/)).toBeInTheDocument();
  });

  it('shows the forbidden content to a volunteer', async () => {
    refreshAs(VOLUNTEER);
    serve();
    open();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'প্রবেশাধিকার নেই' }),
    ).toBeInTheDocument();
    expect(listQueries).toHaveLength(0);
  });
});

describe('the official profile', () => {
  const openProfile = (id: string, tab?: string) =>
    renderApp(<StaffProfilePage />, 'bn', {
      path: '/admin/staff/:userId',
      initialPath: `/admin/staff/${id}${tab ? `?tab=${tab}` : ''}`,
    });

  it('opens on the summary with the role and place and the contact, then shows each part, without accessibility violations', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    const { container, router } = openProfile(official().id);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' }),
    ).toBeInTheDocument();
    // the summary first: nothing to know about the account, where the person works, how to reach them
    expect(screen.getByRole('tab', { name: 'সারাংশ' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('এই মুহূর্তে বিশেষ কিছু নেই।')).toBeInTheDocument();
    const place = screen
      .getByRole('heading', { level: 2, name: 'ভূমিকা ও অবস্থান' })
      .closest('.MuiCard-root') as HTMLElement;
    expect(await within(place).findByText('মানবিক সহায়তা')).toBeInTheDocument();
    expect(await within(place).findByText('রিজিওনাল প্রোগ্রাম ম্যানেজার')).toBeInTheDocument();
    expect(within(place).getByText('সর্বশেষ লগইন')).toBeInTheDocument();
    // the head stays short on a narrow screen: the contact card copies the Job ID
    expect(screen.getAllByText('CSS-201').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Job ID কপি করুন' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'কল করুন' })).toHaveAttribute(
      'href',
      'tel:01711000201',
    );
    expect(screen.getByRole('link', { name: 'ইমেইল করুন' })).toHaveAttribute(
      'href',
      'mailto:rpm.dhaka%40example.org',
    );
    const actions = screen.getByRole('region', { name: 'কাজ' });
    expect(within(actions).getByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).toBeInTheDocument();
    // a new link only while the password is not set
    expect(
      within(actions).queryByRole('button', { name: 'নতুন পাসওয়ার্ড লিঙ্ক' }),
    ).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('tab', { name: 'তথ্য' }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=info'));
    for (const section of ['পরিচয়', 'ভূমিকা ও অবস্থান'])
      expect(screen.getByRole('region', { name: section })).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'ভূমিকা ও অবস্থান' });
    expect(await within(details).findByText('মানবিক সহায়তা')).toBeInTheDocument();
    // the account names no area: none is listed with the role and the program
    expect(within(details).queryByText(/অঞ্চল/)).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('tab', { name: 'অ্যাকাউন্ট' }));
    for (const section of ['অ্যাকাউন্ট', 'ডিভাইস'])
      expect(screen.getByRole('region', { name: section })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('says on the summary that an official has not set the password, and which account is the Main Admin', async () => {
    refreshAs(HEAD);
    serve();
    const first = openProfile(WAITING.id);
    await screen.findByRole('heading', { level: 1, name: 'নতুন কর্মকর্তা' });
    expect(screen.getByText('পাসওয়ার্ড এখনো সেট করেননি')).toBeInTheDocument();
    expect(screen.queryByText('এই মুহূর্তে বিশেষ কিছু নেই।')).toBeNull();
    first.unmount();
  });

  it('keeps the Job ID, the mobile and the email in the band of the person’s card on a wide screen', async () => {
    refreshAs(HEAD);
    serve();
    stubScreen(1280);
    try {
      openProfile(official().id);
      await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
      // the card copies the Job ID alone, and the card and the contacts each copy the mobile
      expect(screen.getAllByRole('button', { name: 'Job ID কপি করুন' })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: /মোবাইল.*কপি করুন/ })).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('edits the profile from the header and offers a new link to an official still waiting', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    openProfile(WAITING.id);
    await screen.findByRole('heading', { level: 1, name: 'নতুন কর্মকর্তা' });
    expect(screen.getAllByText('পাসওয়ার্ডের অপেক্ষায়').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'নতুন পাসওয়ার্ড লিঙ্ক' }));
    await user.click(await screen.findByRole('button', { name: 'নতুন লিঙ্ক পাঠান' }));
    await waitFor(() => expect(renewed).toHaveLength(1));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'প্রোফাইল সম্পাদনা' }));
    expect(
      await screen.findByRole('dialog', { name: 'নতুন কর্মকর্তা-এর প্রোফাইল' }),
    ).toBeInTheDocument();
  });

  it('shows the profile without actions or devices to a role that only reads', async () => {
    refreshAs(PM);
    serve();
    openProfile(official().id, 'account');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'ডিভাইস' })).not.toBeInTheDocument();
  });

  it('lists the extra areas with who gave each and why, gives one and ends one', async () => {
    refreshAs(HEAD);
    serve();
    extraRows = [
      extraArea(),
      extraArea({
        id: '01900000-0000-7000-8000-0000000000a4',
        location: {
          id: '01900000-0000-7000-8000-0000000000a5',
          level: 'district',
          name: { bn: 'ভোলা', en: 'Bhola' },
        },
        endedAt: '2026-11-21T04:00:00.000Z',
        endedBy: { id: '01900000-0000-7000-8000-0000000000a3', displayName: 'ডিপার্টমেন্ট প্রধান' },
        endReason: 'আর দরকার নেই',
      }),
    ];
    const user = userEvent.setup();
    const { container } = openProfile(official().id, 'work');
    const areas = await screen.findByRole('region', { name: 'বাড়তি এলাকা' });
    const live = (await within(areas).findByText('বরিশাল')).closest('li')!;
    expect(within(live).getByText(/^ডিপার্টমেন্ট প্রধান দিয়েছেন, /)).toBeInTheDocument();
    expect(within(live).getByText('কারণ: বন্যার ত্রাণের প্রস্তুতি')).toBeInTheDocument();
    // an ended area stays on the page with who ended it and why, and has no button
    const past = within(areas).getByText('ভোলা').closest('li')!;
    expect(within(past).getByText(/^ডিপার্টমেন্ট প্রধান শেষ করেছেন, /)).toBeInTheDocument();
    expect(within(past).getByText('কারণ: আর দরকার নেই')).toBeInTheDocument();
    expect(within(past).queryByRole('button')).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    // a new area needs a division and a reason; a district is optional
    await user.click(within(areas).getByRole('button', { name: 'এলাকা যোগ করুন' }));
    const dialog = await screen.findByRole('dialog', { name: 'আরপিএম ঢাকা-কে বাড়তি এলাকা দিন' });
    await user.type(
      within(dialog).getByRole('textbox', { name: /কারণ/ }),
      'নতুন প্রকল্পের প্রস্তুতি',
    );
    await user.click(within(dialog).getByRole('button', { name: 'এলাকা দিন' }));
    expect(await within(dialog).findByText('একটি বিভাগ বেছে নিন।')).toBeInTheDocument();
    expect(extraWrites).toEqual([]);
    await user.click(within(dialog).getByRole('combobox', { name: /বিভাগ/ }));
    await user.click(await screen.findByRole('option', { name: 'ঢাকা' }));
    await user.click(within(dialog).getByRole('button', { name: 'এলাকা দিন' }));
    await waitFor(() =>
      expect(extraWrites).toEqual([
        {
          path: 'give',
          body: {
            wholeCountry: false,
            locationId: DIVISION.id,
            reason: 'নতুন প্রকল্পের প্রস্তুতি',
          },
        },
      ]),
    );
    expect(await within(areas).findByText('বাড়তি এলাকা দেওয়া হয়েছে।')).toBeInTheDocument();
    expect(within(areas).getByText('ঢাকা')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // ending takes a reason
    await user.click(
      within((await within(areas).findByText('বরিশাল')).closest('li')!).getByRole('button', {
        name: 'শেষ করুন',
      }),
    );
    const confirm = await screen.findByRole('alertdialog', {
      name: 'বরিশাল: বাড়তি এলাকা শেষ করুন',
    });
    const end = within(confirm).getByRole('button', { name: 'শেষ করুন' });
    expect(end).toBeDisabled();
    await user.type(within(confirm).getByRole('textbox', { name: /কারণ/ }), 'কাজ শেষ');
    await user.click(end);
    await waitFor(() =>
      expect(extraWrites.at(-1)).toEqual({ path: `end:${AREA_ID}`, body: { reason: 'কাজ শেষ' } }),
    );
    expect(await within(areas).findByText('বাড়তি এলাকা শেষ করা হয়েছে।')).toBeInTheDocument();
    expect(within(areas).getByText(/^আমি শেষ করেছেন, /)).toBeInTheDocument();
  }, 20_000);

  it('says so when the end of an area got no answer, and keeps the area', async () => {
    refreshAs(HEAD);
    serve();
    extraRows = [extraArea()];
    server.use(
      http.post('*/api/v1/users/:userId/extra-areas/:areaId/end', () => HttpResponse.error()),
    );
    const user = userEvent.setup();
    openProfile(official().id, 'work');
    const areas = await screen.findByRole('region', { name: 'বাড়তি এলাকা' });
    await user.click(await within(areas).findByRole('button', { name: 'শেষ করুন' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.type(within(confirm).getByRole('textbox', { name: /কারণ/ }), 'কাজ শেষ');
    await user.click(within(confirm).getByRole('button', { name: 'শেষ করুন' }));
    expect(
      await within(confirm).findByText('সার্ভারে পৌঁছানো যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'),
    ).toBeInTheDocument();
    expect(within(areas).getByText('বরিশাল')).toBeInTheDocument();
    expect(within(areas).queryByText('বাড়তি এলাকা শেষ করা হয়েছে।')).not.toBeInTheDocument();
  }, 20_000);

  it('gives the whole country as an Admin or the Department Head alone', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    openProfile(official().id, 'work');
    const areas = await screen.findByRole('region', { name: 'বাড়তি এলাকা' });
    expect(await within(areas).findByText('কোনো বাড়তি এলাকা দেওয়া হয়নি।')).toBeInTheDocument();
    await user.click(within(areas).getByRole('button', { name: 'এলাকা যোগ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: /পুরো দেশ/ }));
    // the whole country names no division
    expect(within(dialog).queryByRole('combobox', { name: /বিভাগ/ })).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'জাতীয় সমন্বয়');
    await user.click(within(dialog).getByRole('button', { name: 'এলাকা দিন' }));
    await waitFor(() =>
      expect(extraWrites).toEqual([
        { path: 'give', body: { wholeCountry: true, reason: 'জাতীয় সমন্বয়' } },
      ]),
    );
    expect(await within(areas).findByText('পুরো দেশ')).toBeInTheDocument();
  }, 20_000);

  it('offers an RPM no whole country, and shows the refusal of an area outside the own reach', async () => {
    refreshAs(RPM);
    serve();
    server.use(
      http.post('*/api/v1/users/:userId/extra-areas', () =>
        HttpResponse.json(
          {
            error: {
              code: 'permission.grant_refused',
              messageKey: 'errors.permission.grant_refused',
              message: 'এই অনুমতি আপনি দিতে পারেন না।',
              requestId: 'req_x',
            },
          },
          { status: 403 },
        ),
      ),
    );
    const user = userEvent.setup();
    openProfile(official().id, 'work');
    const areas = await screen.findByRole('region', { name: 'বাড়তি এলাকা' });
    await user.click(within(areas).getByRole('button', { name: 'এলাকা যোগ করুন' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox', { name: /পুরো দেশ/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /বিভাগ/ }));
    await user.click(await screen.findByRole('option', { name: 'ঢাকা' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'পাশের বিভাগ');
    await user.click(within(dialog).getByRole('button', { name: 'এলাকা দিন' }));
    expect(await within(dialog).findByText('এই অনুমতি আপনি দিতে পারেন না।')).toBeInTheDocument();
  }, 20_000);

  it('leaves the section out for the Monitoring Team and for an official the caller does not reach, and changes nothing on the own profile', async () => {
    // the Monitoring Team holds no right over extra areas: nothing is asked
    refreshAs(MONITORING);
    serve();
    const first = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('region', { name: 'বাড়তি এলাকা' })).not.toBeInTheDocument();
    expect(extraReads).toBe(0);
    first.unmount();

    // a PM outside the official's program is answered "not found"
    resetClientForTests();
    refreshAs(PM);
    serve();
    extraAnswer = 404;
    const second = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    await waitFor(() => expect(extraReads).toBeGreaterThan(0));
    expect(screen.queryByRole('region', { name: 'বাড়তি এলাকা' })).not.toBeInTheDocument();
    second.unmount();

    // nobody gives an area to themselves: the own areas are read, with no button
    resetClientForTests();
    refreshAs({ ...HEAD, id: official().id });
    serve();
    extraRows = [extraArea()];
    openProfile(official().id, 'work');
    const areas = await screen.findByRole('region', { name: 'বাড়তি এলাকা' });
    expect(await within(areas).findByText('বরিশাল')).toBeInTheDocument();
    expect(within(areas).queryByRole('button', { name: 'এলাকা যোগ করুন' })).not.toBeInTheDocument();
    expect(within(areas).queryByRole('button', { name: 'শেষ করুন' })).not.toBeInTheDocument();
  }, 20_000);

  it('changes the role with a reason and the version read on opening, and lists the roles held', async () => {
    refreshAs(HEAD);
    serve();
    const user = userEvent.setup();
    const { container } = openProfile(official().id, 'work');
    const history = await screen.findByRole('region', { name: 'রোলের ইতিহাস' });
    const now = (await within(history).findByText('রিজিওনাল প্রোগ্রাম ম্যানেজার')).closest('li')!;
    expect(within(now).getByText('এখন')).toBeInTheDocument();
    expect(within(now).getByText(/^ডিপার্টমেন্ট প্রধান দিয়েছেন, /)).toBeInTheDocument();
    const before = within(history).getByText('প্রজেক্ট এক্সিকিউটিভ').closest('li')!;
    expect(within(before).getByText(/^ডিপার্টমেন্ট প্রধান শেষ করেছেন, /)).toBeInTheDocument();
    expect(within(before).getByText(/^সিস্টেম দিয়েছেন, /)).toBeInTheDocument();
    expect(within(before).queryByText('এখন')).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'রোল বদলান' }));
    const dialog = await screen.findByRole('dialog', { name: 'আরপিএম ঢাকা-এর রোল বদলান' });
    expect(
      within(dialog).getByText('এখনকার রোল: রিজিওনাল প্রোগ্রাম ম্যানেজার'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /নতুন রোল/ }));
    // the present role is no change, and the two roles at the top are an Admin's to give
    expect(screen.queryByRole('option', { name: 'রিজিওনাল প্রোগ্রাম ম্যানেজার' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'ডিপার্টমেন্ট হেড' })).toBeNull();
    await user.click(screen.getByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'নতুন দায়িত্ব');
    await user.click(within(dialog).getByRole('button', { name: 'রোল বদলান' }));
    await waitFor(() =>
      expect(roleChanges).toEqual([
        { body: { roleKey: 'project_executive', reason: 'নতুন দায়িত্ব' }, ifMatch: '"u1"' },
      ]),
    );
    expect(await screen.findByText('রোল বদলানো হয়েছে।')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }, 20_000);

  it('leads to the handover page while work of the old role waits, and keeps the dialog', async () => {
    refreshAs(HEAD);
    serve();
    server.use(
      http.post('*/api/v1/users/:userId/role', () =>
        HttpResponse.json(
          {
            error: {
              code: 'handover.items_outstanding',
              messageKey: 'errors.handover.items_outstanding',
              message: 'কিছু অপেক্ষমাণ কাজ এখনও হস্তান্তর করা হয়নি।',
              requestId: 'req_x',
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    openProfile(official().id);
    await user.click(await screen.findByRole('button', { name: 'রোল বদলান' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: /নতুন রোল/ }));
    await user.click(await screen.findByRole('option', { name: 'প্রজেক্ট এক্সিকিউটিভ' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কারণ/ }), 'নতুন দায়িত্ব');
    await user.click(within(dialog).getByRole('button', { name: 'রোল বদলান' }));
    expect(
      await within(dialog).findByText(/এই কর্মকর্তার কিছু কাজ এখনো অন্য কাউকে দেওয়া হয়নি।/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'হ্যান্ডওভারের পাতা' })).toHaveAttribute(
      'href',
      '/admin/handover',
    );
    expect(screen.queryByText('রোল বদলানো হয়েছে।')).not.toBeInTheDocument();
  }, 20_000);

  it('says so with a retry when the roles do not load, and sends nothing until they do', async () => {
    refreshAs(HEAD);
    serve();
    let rolesDown = true;
    server.use(
      http.get('*/api/v1/roles', () =>
        rolesDown
          ? // a refusal is not asked again by itself, so the retry is the person's
            HttpResponse.json(
              {
                error: { code: 'rate.limited', message: 'অনেকবার চেষ্টা হয়েছে।', requestId: 'r' },
              },
              { status: 429 },
            )
          : HttpResponse.json({
              data: [
                {
                  key: 'project_executive',
                  name: { bn: 'প্রজেক্ট এক্সিকিউটিভ', en: 'Project Executive' },
                  kind: 'official',
                  globalScope: false,
                },
              ],
              meta: {},
            }),
      ),
    );
    const user = userEvent.setup();
    openProfile(official().id);
    await user.click(await screen.findByRole('button', { name: 'রোল বদলান' }));
    const dialog = await screen.findByRole('dialog');
    const retry = await within(dialog).findByRole('button', { name: 'আবার চেষ্টা করুন' });
    expect(within(dialog).getByRole('button', { name: 'রোল বদলান' })).toBeDisabled();
    expect(within(dialog).queryByRole('combobox', { name: /নতুন রোল/ })).not.toBeInTheDocument();
    rolesDown = false;
    await user.click(retry);
    expect(await within(dialog).findByRole('combobox', { name: /নতুন রোল/ })).toBeInTheDocument();
    expect(roleChanges).toEqual([]);
  }, 20_000);

  it('offers an Admin the Department Head, and says the role asks for the longer password', async () => {
    refreshAs({ ...HEAD, roles: ['admin'] });
    serve();
    const user = userEvent.setup();
    openProfile(official().id);
    await user.click(await screen.findByRole('button', { name: 'রোল বদলান' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: /নতুন রোল/ }));
    await user.click(await screen.findByRole('option', { name: 'ডিপার্টমেন্ট হেড' }));
    expect(
      within(dialog).getByText(/পরের লগইনে তাঁকে 12 অক্ষরের নতুন পাসওয়ার্ড বেছে নিতে হবে।/),
    ).toBeInTheDocument();
  }, 20_000);

  it('offers no role change to the Monitoring Team, on the own profile or for the Main Admin, and leaves out a history it may not read', async () => {
    refreshAs(MONITORING);
    serve();
    const first = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'রোল বদলান' })).not.toBeInTheDocument();
    first.unmount();

    resetClientForTests();
    refreshAs({ ...HEAD, id: official().id });
    serve();
    const second = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'রোল বদলান' })).not.toBeInTheDocument();
    second.unmount();

    resetClientForTests();
    refreshAs(HEAD);
    serve();
    server.use(
      http.get('*/api/v1/users/:id', () =>
        HttpResponse.json({
          data: {
            ...official(),
            mobile: null,
            email: null,
            lastLoginAt: null,
            isSystemOwner: true,
          },
          meta: { etag: '"u1"' },
        }),
      ),
    );
    const third = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'রোল বদলান' })).not.toBeInTheDocument();
    third.unmount();

    // a PM outside the person's program is answered "not found" for the history
    resetClientForTests();
    refreshAs(PM);
    serve();
    roleAnswer = 404;
    openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    await waitFor(() => expect(screen.queryByText('রোলের ইতিহাস')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'রোল বদলান' })).not.toBeInTheDocument();
  }, 20_000);

  it("shows no devices to an RPM, who reaches volunteers' devices only", async () => {
    refreshAs(RPM);
    serve();
    openProfile(official().id, 'account');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'ডিভাইস' })).not.toBeInTheDocument();
  });

  it("shows the official's photo and their projects with the figures to the Department Head", async () => {
    refreshAs(HEAD);
    serve();
    server.use(
      http.get(`*/api/v1/users/${official().id}`, () =>
        HttpResponse.json(
          {
            data: {
              ...official({ photoFileId: PHOTO }),
              mobile: null,
              email: null,
              lastLoginAt: null,
              isSystemOwner: false,
            },
            meta: { requestId: 'r' },
          },
          { headers: { ETag: '"1"' } },
        ),
      ),
    );
    const { container } = openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    await waitFor(() =>
      expect(container.querySelector('img[src^="data:image/png"]')).not.toBeNull(),
    );
    const work = await screen.findByRole('region', { name: 'প্রকল্প ও কাজ' });
    expect(await within(work).findByText('শীতবস্ত্র ২০২৬')).toBeInTheDocument();
    expect(within(work).getByText('তাঁর সিদ্ধান্ত')).toBeInTheDocument();
    // the figures under the head, from the same read: the projects, the reviews and the approvals
    const figures = container.querySelector('.profile-figures') as HTMLElement;
    expect(
      within(figures)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['প্রকল্প', 'রিভিউ', 'অনুমোদন']);
    expect(
      within(figures)
        .getAllByRole('definition')
        .map((value) => value.textContent),
    ).toEqual(['1', '5', '80']);
  });

  it("shows the projects section to the official's PM, and leaves it out outside their programs", async () => {
    refreshAs(PM);
    serve();
    openProfile(official().id, 'work');
    expect(await screen.findByRole('region', { name: 'প্রকল্প ও কাজ' })).toBeInTheDocument();
    serve();
    workAnswer = 'not_found';
    openProfile(official().id, 'work');
    await waitFor(() => expect(workReads).toBe(1));
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' })).toHaveLength(2),
    );
    expect(screen.getAllByRole('region', { name: 'প্রকল্প ও কাজ' })).toHaveLength(1);
  });

  it('does not ask for the projects of an official for an RPM', async () => {
    refreshAs(RPM);
    serve();
    openProfile(official().id, 'work');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('region', { name: 'প্রকল্প ও কাজ' })).not.toBeInTheDocument();
    expect(workReads).toBe(0);
  });

  it('shows the devices to an Admin', async () => {
    refreshAs({ ...ME, roles: ['admin'] });
    serve();
    openProfile(official().id, 'account');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.getByRole('region', { name: 'ডিভাইস' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).toBeInTheDocument();
  });

  it('shows the Monitoring Team the profile, without the actions or the devices', async () => {
    refreshAs({ ...ME, roles: ['monitoring_team'] });
    serve();
    openProfile(official().id, 'account');
    await screen.findByRole('heading', { level: 1, name: 'আরপিএম ঢাকা' });
    expect(screen.queryByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'ডিভাইস' })).not.toBeInTheDocument();
  });

  it("says the official was not found, for a missing id and for a volunteer's id", async () => {
    refreshAs(HEAD);
    serve();
    server.use(
      http.get('*/api/v1/users/:id', ({ params }) =>
        params.id === 'missing'
          ? HttpResponse.json(
              { error: { code: 'permission.not_found', message: 'Not found.', requestId: 'r' } },
              { status: 404 },
            )
          : HttpResponse.json({
              data: { ...official(), kind: 'volunteer', mobile: null, email: null },
              meta: { etag: '"u1"' },
            }),
      ),
    );
    const missing = openProfile('missing');
    expect(await screen.findByText('এই অফিসিয়ালকে পাওয়া যায়নি।')).toBeInTheDocument();
    missing.unmount();
    resetClientForTests();
    openProfile(official().id);
    expect(await screen.findByText('এই অফিসিয়ালকে পাওয়া যায়নি।')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'প্রোফাইল সম্পাদনা' })).not.toBeInTheDocument();
  });

  it('shows an error with a retry that reads the official again', async () => {
    refreshAs(HEAD);
    serve();
    let reads = 0;
    server.use(
      http.get('*/api/v1/users/:id', () => {
        reads += 1;
        return HttpResponse.json(
          { error: { code: 'server.error', message: 'Failed.', requestId: 'req_x' } },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    openProfile(official().id);
    await user.click(await screen.findByRole('button', { name: /আবার চেষ্টা করুন/ }));
    await waitFor(() => expect(reads).toBe(2));
  });

  it('shows the forbidden content to a volunteer without asking the server', async () => {
    refreshAs(VOLUNTEER);
    serve();
    openProfile(official().id);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'প্রবেশাধিকার নেই' }),
    ).toBeInTheDocument();
  });
});
