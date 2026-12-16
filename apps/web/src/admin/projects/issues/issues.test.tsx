import type { Me } from '@css/shared/auth';
import { bn } from '@css/shared/i18n';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import {
  HELD_ISSUE,
  NASRIN,
  NEW_ISSUE,
  PROJECT_ID,
  serveIssues,
  SOLVED_ISSUE,
} from '../../../../test/msw/issues';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { tabsFor } from '../frame/tabs';
import { RaiseDialog } from './IssueDialogs';
import { IssuesPage } from './IssuesPage';

// The issue log of a project in the office: the tabs by status, the filters in the address, an
// issue in full with its history, its steps by what the server allows, and a new issue. Test data
// only.
const t = bn.issues;
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PROCUREMENT: Me = { ...ME, roles: ['procurement_team'] };
const VOLUNTEER: Me = { ...ME, kind: 'volunteer', roles: ['volunteer_paid'] };

const open = (me: Me = RPM, search = '') => {
  refreshAs(me);
  return renderApp(<IssuesPage />, 'bn', {
    path: '/admin/projects/:projectId/issues',
    initialPath: `/admin/projects/${PROJECT_ID}/issues${search}`,
  });
};
const detail = () => screen.findByRole('dialog', { name: t.detail.title });
const button = (name: string) => ({ name });

beforeEach(() => {
  resetClientForTests();
});

describe('the issue tab of a session', () => {
  it('stands only where the project keeps an issue log', () => {
    const keys = (issueLog?: boolean) =>
      tabsFor(PROCUREMENT, { workflowKey: 'construction', issueLog }).map((tab) => tab.key);
    expect(keys(true)).toContain('issues');
    expect(keys(false)).not.toContain('issues');
    expect(keys()).not.toContain('issues');
  });
});

describe('the issue log', () => {
  it('lists what still waits first, with the count of each status', async () => {
    const asked = serveIssues();
    const { container } = open();
    const table = await screen.findByRole('table', { name: t.office.list });
    expect(
      await within(table).findByRole('row', { name: /ইট এখনো আসেনি.*আমেনা খাতুন/ }),
    ).toHaveTextContent(t.office.no_holder);
    expect(within(table).getByRole('row', { name: /জমির সীমানা/ })).toHaveTextContent(NASRIN.name);
    expect(within(table).queryByText(/রড কম এসেছে/)).toBeNull();
    const tabs = screen.getByRole('tablist', { name: t.office.tabs });
    expect(within(tabs).getByRole('tab', { name: /বাকি.*2/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(tabs).getByRole('tab', { name: /সমাধান হয়েছে.*1/ })).toBeVisible();
    expect(asked.list[0]).toMatchObject({ status: 'open', page: '1' });
    expect(screen.queryByRole('button', button(t.office.raise))).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('reads the status, the type and the own part from the address', async () => {
    const asked = serveIssues();
    open(RPM, '?status=resolved&type=material&person=assigned_to_me');
    expect(await screen.findByRole('row', { name: /রড কম এসেছে/ })).toBeVisible();
    expect(asked.list[0]).toMatchObject({
      status: 'resolved',
      typeCode: 'material',
      person: 'assigned_to_me',
    });
  });

  it('opens the issue the address names, with its history and no step the server refuses', async () => {
    serveIssues();
    open(PROCUREMENT, `?issue=${SOLVED_ISSUE.id}`);
    const panel = await detail();
    expect(await within(panel).findByText(t.office.no_application)).toBeVisible();
    const history = within(panel).getByRole('list', { name: t.detail.history });
    expect(within(history).getByText(t.detail.event.raised)).toBeVisible();
    expect(within(history).getByText('বাকি রড পাঠানো হয়েছে।')).toBeVisible();
    expect(within(panel).getByRole('button', button(t.action.reopen))).toBeVisible();
    expect(within(panel).queryByRole('button', button(t.action.resolve))).toBeNull();
    expect(within(panel).queryByRole('button', button(t.action.assign))).toBeNull();
    expect(within(panel).queryByRole('button', button(t.action.add_photos))).toBeNull();
  });

  it('gives an issue to a person of the project', async () => {
    const asked = serveIssues();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('rowheader', { name: /ইট এখনো আসেনি/ }));
    await user.click(await within(await detail()).findByRole('button', button(t.action.assign)));
    const dialog = await screen.findByRole('dialog', { name: t.assign_dialog.title });
    const submit = within(dialog).getByRole('button', button(t.assign_dialog.submit));
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByRole('combobox', { name: /নাম/ }), 'নাসরিন');
    await user.click(
      await screen.findByRole('option', { name: 'নাসরিন সুলতানা · প্রকিউরমেন্ট টিম' }),
    );
    await waitFor(() => expect(asked.people).toContain('নাসরিন'));
    await user.click(submit);
    expect(await within(await detail()).findByText(t.done.assigned)).toBeVisible();
    expect(asked.steps).toEqual([
      {
        id: NEW_ISSUE.id,
        step: 'assign',
        ifMatch: NEW_ISSUE.version,
        body: { assigneeUserId: NASRIN.id },
      },
    ]);
  });

  it('solves an issue only with the solution in words', async () => {
    const asked = serveIssues();
    const user = userEvent.setup();
    open(PROCUREMENT, `?issue=${HELD_ISSUE.id}`);
    const panel = await detail();
    expect(await within(panel).findByText(`দায়িত্ব পেয়েছেন ${NASRIN.name}`)).toBeVisible();
    await user.click(within(panel).getByRole('button', button(t.action.resolve)));
    const dialog = await screen.findByRole('alertdialog', { name: t.resolve_dialog.title });
    const confirm = within(dialog).getByRole('button', button(t.action.resolve));
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'সীমানা মেপে ঠিক হয়েছে');
    await user.click(confirm);
    expect(await within(await detail()).findByText(t.done.resolved)).toBeVisible();
    expect(asked.steps[0]).toMatchObject({
      step: 'resolve',
      ifMatch: HELD_ISSUE.version,
      body: { resolution: 'সীমানা মেপে ঠিক হয়েছে' },
    });
  });

  it('opens a solved issue again with a reason', async () => {
    const asked = serveIssues();
    const user = userEvent.setup();
    open(RPM, `?status=resolved&issue=${SOLVED_ISSUE.id}`);
    await user.click(await within(await detail()).findByRole('button', button(t.action.reopen)));
    const dialog = await screen.findByRole('alertdialog', { name: t.reopen_dialog.title });
    await user.type(within(dialog).getByRole('textbox'), 'আবার কম পড়েছে');
    await user.click(within(dialog).getByRole('button', button(t.action.reopen)));
    expect(await within(await detail()).findByText(t.done.reopened)).toBeVisible();
    expect(asked.steps[0]).toMatchObject({ step: 'reopen', body: { reason: 'আবার কম পড়েছে' } });
  });

  it('says so when somebody moved the issue first', async () => {
    serveIssues({ refusal: 412 });
    const user = userEvent.setup();
    open(PROCUREMENT, `?issue=${HELD_ISSUE.id}`);
    await user.click(await within(await detail()).findByRole('button', button(t.action.resolve)));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'শেষ');
    await user.click(within(dialog).getByRole('button', button(t.action.resolve)));
    expect(await within(await detail()).findByText(t.done.changed)).toBeVisible();
  });

  it('raises an issue and opens it for its photos', async () => {
    const asked = serveIssues({
      issues: [{ ...NEW_ISSUE, raisedBy: { id: ME.id, name: ME.displayName } }],
      mayRaise: true,
    });
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', button(t.office.raise)));
    const dialog = await screen.findByRole('dialog', { name: t.raise_dialog.title });
    // a project that builds no houses asks for none
    expect(within(dialog).queryByRole('combobox', { name: t.raise_dialog.house })).toBeNull();
    await user.click(within(dialog).getByRole('button', button(t.raise_dialog.submit)));
    expect(asked.raised).toEqual([]);
    await user.click(within(dialog).getByRole('combobox', { name: /ধরন/ }));
    await user.click(await screen.findByRole('option', { name: 'মালামাল' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কী সমস্যা/ }), 'সিমেন্ট জমে গেছে');
    await user.click(within(dialog).getByRole('button', button(t.raise_dialog.submit)));
    const panel = await detail();
    expect(within(panel).getByText(t.done.raised)).toBeVisible();
    expect(await within(panel).findByText('সিমেন্ট জমে গেছে')).toBeVisible();
    expect(asked.raised).toEqual([
      {
        clientUuid: expect.any(String),
        typeCode: 'material',
        description: 'সিমেন্ট জমে গেছে',
      },
    ]);
  });

  it('says an issue out of reach was not found, and is closed to a volunteer', async () => {
    serveIssues({ issues: [] });
    const view = open(RPM, `?issue=${NEW_ISSUE.id}`);
    expect(await within(await detail()).findByText(t.detail.not_found)).toBeVisible();
    view.unmount();
    resetClientForTests();
    open(VOLUNTEER);
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeVisible();
  });
});

describe('a new issue of a project that builds houses', () => {
  it('names the house, found by name', async () => {
    refreshAs(RPM);
    const asked = serveIssues({ mayRaise: true });
    const searched: (string | null)[] = [];
    server.use(
      http.get(`*/api/v1/projects/${PROJECT_ID}/houses`, ({ request }) => {
        searched.push(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({
          data: [
            {
              id: NEW_ISSUE.application.id,
              appNo: 'APP-2026-00011',
              beneficiaryName: 'আমেনা খাতুন',
            },
          ],
          meta: { nextCursor: null, prevCursor: null, total: 1 },
        });
      }),
    );
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderApp(
      <RaiseDialog
        projectId={PROJECT_ID}
        types={[{ code: 'land', label: { bn: 'জমি', en: 'Land' } }]}
        houses
        onDone={onDone}
        onCancel={() => undefined}
      />,
      'bn',
    );
    const dialog = await screen.findByRole('dialog', { name: t.raise_dialog.title });
    await user.click(within(dialog).getByRole('combobox', { name: /ধরন/ }));
    await user.click(await screen.findByRole('option', { name: 'জমি' }));
    await user.type(within(dialog).getByRole('combobox', { name: /কোন ঘরে/ }), 'আমেনা');
    await user.click(await screen.findByRole('option', { name: 'আমেনা খাতুন · APP-2026-00011' }));
    await user.type(within(dialog).getByRole('textbox', { name: /কী সমস্যা/ }), 'সীমানায় বাধা');
    await user.click(within(dialog).getByRole('button', button(t.raise_dialog.submit)));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(searched).toContain('আমেনা');
    expect(asked.raised[0]).toMatchObject({ applicationId: NEW_ISSUE.application.id });
  });
});
