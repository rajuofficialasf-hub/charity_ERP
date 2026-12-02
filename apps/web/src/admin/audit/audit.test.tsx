import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { server } from '../../../test/msw/server';
import { resetClientForTests } from '../../api/client';
import { AuditPage } from './AuditPage';

// The audit viewer of the global roles: filters in the request, the entry with its old and new
// values, and the whole history of an entity. Test data only.
const MONITORING: Me = { ...ME, roles: ['monitoring_team'] };
const PM: Me = { ...ME, roles: ['program_manager'] };

const ENTRY = {
  id: '01900000-0000-7000-8000-0000000000e1',
  createdAt: '2026-10-17T05:00:00.000Z',
  action: 'settings.change',
  entityType: 'reference_list',
  entityId: '01900000-0000-7000-8000-0000000000e9',
  actor: { id: '01900000-0000-7000-8000-0000000000e2', name: 'নমুনা মনিটরিং' },
  actorRole: 'monitoring_team',
  reason: null,
  ip: '10.1.2.3',
  deviceSessionId: null,
  old: { reviewPendingDays: 7 },
  new: { reviewPendingDays: 8 },
};

let requests: URLSearchParams[];

function serve(answer?: (params: URLSearchParams) => Response | undefined) {
  requests = [];
  server.use(
    http.get('*/api/v1/audit-log', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      const special = answer?.(params);
      if (special) return special;
      return HttpResponse.json({
        data: [ENTRY],
        meta: {
          nextCursor: params.get('cursor') ? null : 'page-2',
          prevCursor: params.get('cursor') ? 'page-1' : null,
          from: '2026-09-17',
          to: '2026-10-17',
        },
      });
    }),
  );
}

const open = () => renderApp(<AuditPage />, 'bn', { path: '/admin/audit' });

beforeEach(() => {
  resetClientForTests();
});

describe('the audit viewer', () => {
  it('lists the entries newest first with the range the server used', async () => {
    refreshAs(MONITORING);
    serve();
    const { container } = open();
    const table = await screen.findByRole('table', { name: 'অডিট লগের এন্ট্রি' });
    // the table stands while its rows load
    expect((await within(table).findAllByText('settings.change')).length).toBeGreaterThan(0);
    expect(screen.getByText('সময়সীমা: 17-09-2026 থেকে 17-10-2026')).toBeInTheDocument();
    expect(screen.getByText('জবাবদিহি')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'শুধু পড়ার জন্য' })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('reads the next page with the cursor the server gave', async () => {
    refreshAs(MONITORING);
    serve();
    open();
    await screen.findByRole('table', { name: 'অডিট লগের এন্ট্রি' });
    await userEvent.setup().click(await screen.findByRole('button', { name: /পরের/ }));
    await waitFor(() => expect(requests.at(-1)?.get('cursor')).toBe('page-2'));
  });

  it('shows the message of a range the server refuses, and the error state of a refused read', async () => {
    refreshAs(MONITORING);
    serve((params) =>
      params.get('action') === 'boom'
        ? HttpResponse.json(
            { error: { code: 'permission.denied', message: 'অনুমতি নেই।', requestId: 'req_y' } },
            { status: 403 },
          )
        : HttpResponse.json(
            {
              error: {
                code: 'validation.failed',
                message: 'কিছু তথ্য সঠিক নয়।',
                requestId: 'req_x',
                details: [
                  {
                    path: 'from',
                    code: 'audit.range_required',
                    message: 'সর্বোচ্চ 366 দিনের একটি তারিখের পরিসর বেছে নিন।',
                  },
                ],
              },
            },
            { status: 422 },
          ),
    );
    open();
    expect(
      (await screen.findAllByText('সর্বোচ্চ 366 দিনের একটি তারিখের পরিসর বেছে নিন।')).length,
    ).toBeGreaterThan(0);
    const user = userEvent.setup();
    await user.type(screen.getAllByRole('textbox', { name: /^কাজ/ })[0]!, 'boom');
    await user.tab();
    expect(await screen.findByText('কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।')).toBeInTheDocument();
  });

  it('says so when a typed action is not a valid code', async () => {
    refreshAs(MONITORING);
    serve();
    open();
    await screen.findByRole('table', { name: 'অডিট লগের এন্ট্রি' });
    const user = userEvent.setup();
    const action = screen.getAllByRole('textbox', { name: /^কাজ/ })[0]!;
    await user.type(action, 'settings change');
    await user.tab();
    expect(action).toHaveAttribute('aria-invalid', 'true');
    expect(requests.every((r) => r.get('action') === null)).toBe(true);
  });

  it('sends the action as a filter', async () => {
    refreshAs(MONITORING);
    serve();
    open();
    await screen.findByRole('table', { name: 'অডিট লগের এন্ট্রি' });
    const user = userEvent.setup();
    const action = screen.getAllByRole('textbox', { name: /^কাজ/ })[0]!;
    // Enter applies it, as leaving the field does
    await user.type(action, 'settings.change{Enter}');
    await waitFor(() => expect(requests.at(-1)?.get('action')).toBe('settings.change'));
  });

  it('opens an entry with the old and new values side by side and shows its whole history', async () => {
    refreshAs(MONITORING);
    serve();
    open();
    const user = userEvent.setup();
    const [details] = await screen.findAllByRole('button', {
      name: 'settings.change বিস্তারিত দেখুন',
    });
    await user.click(details!);
    const drawer = await screen.findByRole('dialog', { name: 'অডিট এন্ট্রি' });
    const before = within(drawer).getByRole('region', { name: 'আগের মান' });
    const after = within(drawer).getByRole('region', { name: 'নতুন মান' });
    expect(before).toHaveTextContent('"reviewPendingDays": 7');
    expect(after).toHaveTextContent('"reviewPendingDays": 8');
    expect(within(drawer).getByText('10.1.2.3')).toBeInTheDocument();
    // what changed, read from the two values
    const changes = within(drawer).getByRole('region', { name: 'কী বদলাল' });
    expect(changes).toHaveTextContent('reviewPendingDays');
    expect(changes).toHaveTextContent('7 থেকে 8');
    await user.click(within(drawer).getByRole('button', { name: 'এই বিষয়ের পুরো ইতিহাস' }));
    await waitFor(() => expect(requests.at(-1)?.get('entityId')).toBe(ENTRY.entityId));
    expect(requests.at(-1)?.get('entityType')).toBe('reference_list');
    expect(await screen.findByText(/একটি বিষয়ের পুরো ইতিহাস/)).toBeInTheDocument();
  });

  it('names whom an entry is about, and the permissions a change added and took away', async () => {
    refreshAs(MONITORING);
    serve(() =>
      HttpResponse.json({
        data: [
          {
            ...ENTRY,
            action: 'permission_change',
            entityType: 'user',
            entityName: 'নমুনা কর্মকর্তা',
            old: {
              grants: ['permission.view', 'audit.view'],
              overrides: [
                { id: 'g1', permission: 'budget.view', scopeType: 'PROJECT', scopeRef: 'x' },
              ],
            },
            new: {
              grants: ['permission.view', 'application.review'],
              overrides: [],
            },
          },
        ],
        meta: { nextCursor: null, prevCursor: null, from: '2026-09-17', to: '2026-10-17' },
      }),
    );
    open();
    const user = userEvent.setup();
    const [details] = await screen.findAllByRole('button', {
      name: 'permission_change বিস্তারিত দেখুন',
    });
    await user.click(details!);
    const drawer = await screen.findByRole('dialog', { name: 'অডিট এন্ট্রি' });
    expect(within(drawer).getByText('নমুনা কর্মকর্তা (user)')).toBeInTheDocument();
    const changes = within(drawer).getByRole('region', { name: 'কী বদলাল' });
    expect(changes).toHaveTextContent('যোগ হয়েছে: application.review');
    expect(changes).toHaveTextContent('বাদ গেছে: audit.view');
    // an object in a list reads as its plain fields, its ids left out, never as JSON
    expect(changes).toHaveTextContent('বাদ গেছে: permission: budget.view · scopeType: PROJECT');
    expect(changes).not.toHaveTextContent('{');
    expect(changes).not.toHaveTextContent('scopeRef');
  });

  it('shows the forbidden content to a Program Manager', async () => {
    refreshAs(PM);
    serve();
    open();
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('অডিট লগ');
    expect(requests).toHaveLength(0);
  });
});
