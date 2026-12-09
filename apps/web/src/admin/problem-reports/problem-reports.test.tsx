import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { NEW_REPORT, RESOLVED_REPORT, serveReports } from '../../../test/msw/problem-reports';
import { resetClientForTests } from '../../api/client';
import { ProblemReportsPage } from './ProblemReportsPage';

// The readers' list of problem reports: the tabs by status, a report in full, and its moves.
// Test data only.
const MONITORING: Me = { ...ME, roles: ['monitoring_team'] };
const PM: Me = { ...ME, roles: ['program_manager'] };

const open = (search = '') =>
  renderApp(<ProblemReportsPage />, 'bn', {
    path: '/admin/problem-reports',
    initialPath: `/admin/problem-reports${search}`,
  });

/** Opens the report of a reporter from the list. */
const openReport = async (user: ReturnType<typeof userEvent.setup>) => {
  const table = await screen.findByRole('table', { name: 'রিপোর্টের তালিকা' });
  await user.click(await within(table).findByRole('rowheader', { name: /করিম উদ্দিন/ }));
  return screen.findByRole('dialog', { name: 'রিপোর্টের বিস্তারিত' });
};

beforeEach(() => {
  resetClientForTests();
});

describe('the problem reports page', () => {
  it('lists the new reports first and opens one in full, without accessibility violations', async () => {
    refreshAs(MONITORING);
    const asked = serveReports({ all: [NEW_REPORT, RESOLVED_REPORT] });
    const user = userEvent.setup();
    const { container } = open();
    expect(await screen.findByRole('heading', { name: 'সমস্যার রিপোর্ট' })).toBeVisible();
    const tabs = screen.getByRole('tablist', { name: 'রিপোর্টের অবস্থা' });
    expect(within(tabs).getByRole('tab', { name: 'নতুন' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectNoAxeViolations(container);
    const detail = await openReport(user);
    expect(detail).toHaveTextContent('ছবি তোলার পর পাঠান চাপলে কিছু হয় না।');
    // the page is shown as text, never as a link
    expect(detail).toHaveTextContent('/my-projects');
    expect(within(detail).queryByRole('link', { name: '/my-projects' })).toBeNull();
    expect(within(detail).getByText(/স্বেচ্ছাসেবক/)).toBeVisible();
    expect(asked.list[0]).toContain('status=new');
  });

  it('takes a report up as it was read', async () => {
    refreshAs(MONITORING);
    const asked = serveReports({ all: [NEW_REPORT] });
    const user = userEvent.setup();
    open();
    const detail = await openReport(user);
    await user.click(within(detail).getByRole('button', { name: 'কাজ শুরু করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'কাজ শুরু করবেন?' });
    await user.click(within(dialog).getByRole('button', { name: 'কাজ শুরু করুন' }));
    expect(await screen.findByText('রিপোর্টে কাজ শুরু হয়েছে।')).toBeVisible();
    expect(asked.moves).toEqual([
      { id: NEW_REPORT.id, ifMatch: NEW_REPORT.version, body: { status: 'in_progress' } },
    ]);
  });

  it('asks for a comment before a report is resolved', async () => {
    refreshAs(MONITORING);
    const asked = serveReports({ all: [NEW_REPORT] });
    const user = userEvent.setup();
    open();
    const detail = await openReport(user);
    await user.click(within(detail).getByRole('button', { name: 'সমাধান হয়েছে' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'সমাধান জানান' });
    const confirm = within(dialog).getByRole('button', { name: 'সমাধান হয়েছে' });
    // no comment, no resolve
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'ঠিক করা হয়েছে');
    await user.click(confirm);
    expect(await screen.findByText('রিপোর্টটির সমাধান জানানো হয়েছে।')).toBeVisible();
    expect(asked.moves).toEqual([
      {
        id: NEW_REPORT.id,
        ifMatch: NEW_REPORT.version,
        body: { status: 'resolved', comment: 'ঠিক করা হয়েছে' },
      },
    ]);
  });

  it('says so when another reader moved the report first', async () => {
    refreshAs(MONITORING);
    serveReports({ all: [NEW_REPORT], moveRefusal: 412 });
    const user = userEvent.setup();
    open();
    const detail = await openReport(user);
    await user.click(within(detail).getByRole('button', { name: 'কাজ শুরু করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'কাজ শুরু করবেন?' });
    await user.click(within(dialog).getByRole('button', { name: 'কাজ শুরু করুন' }));
    expect(
      await screen.findByText('রিপোর্টটি এর মধ্যে বদলে গেছে। তালিকা আবার পড়া হয়েছে।'),
    ).toBeVisible();
  });

  it('offers no move on a report the reader may not move, and keeps the tab in the address', async () => {
    refreshAs(MONITORING);
    const asked = serveReports({ all: [{ ...NEW_REPORT, status: 'resolved', mayManage: true }] });
    const user = userEvent.setup();
    open('?status=resolved');
    const detail = await openReport(user);
    expect(within(detail).queryByRole('button', { name: 'কাজ শুরু করুন' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'সমাধান হয়েছে' })).toBeNull();
    await waitFor(() => expect(asked.list[0]).toContain('status=resolved'));
  });

  it('is not shown to a role that does not read the reports', async () => {
    refreshAs(PM);
    serveReports();
    open();
    expect(await screen.findByRole('heading', { name: 'প্রবেশাধিকার নেই' })).toBeVisible();
    expect(screen.queryByRole('table', { name: 'রিপোর্টের তালিকা' })).toBeNull();
  });
});
