import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../test/auth';
import { NEW_REPORT, RESOLVED_REPORT, serveReports } from '../../../test/msw/problem-reports';
import { resetClientForTests } from '../../api/client';
import { MyReportsPage } from './MyReportsPage';
import { cameFrom, ReportProblemPage } from './ReportProblemPage';

// A person reports a problem with the app and reads the replies to their reports. Test data only.
const VOLUNTEER: Me = {
  ...ME,
  kind: 'volunteer',
  roles: ['general_volunteer'],
  volunteerId: '01900000-0000-7000-8000-0000000000e3',
};

const openForm = (locale: 'bn' | 'en' = 'bn') =>
  renderApp(<ReportProblemPage />, locale, { path: '/report-problem' });

beforeEach(() => {
  resetClientForTests();
  refreshAs(VOLUNTEER);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the report a problem page', () => {
  it('refuses an empty description and sends nothing, without accessibility violations', async () => {
    const asked = serveReports();
    const user = userEvent.setup();
    const { container } = openForm();
    expect(await screen.findByRole('heading', { name: 'সমস্যা জানান' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'পাঠান' }));
    expect(
      await screen.findByRole('textbox', { name: /কী সমস্যা হয়েছে/ }),
    ).toHaveAccessibleDescription('এই ঘরটি পূরণ করুন।');
    expect(asked.sent).toHaveLength(0);
    await expectNoAxeViolations(container);
  });

  it('sends the description with the app version and the language, then its photo', async () => {
    const asked = serveReports();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const user = userEvent.setup();
    openForm();
    await user.type(
      await screen.findByRole('textbox', { name: /কী সমস্যা হয়েছে/ }),
      'পাঠান চাপলে কিছু হয় না',
    );
    const [input] = await screen.findAllByLabelText('গ্যালারি থেকে নিন');
    await user.upload(input!, new File(['png'], 'screen.png', { type: 'image/png' }));
    await user.click(screen.getByRole('button', { name: 'পাঠান' }));
    expect(await screen.findByText('রিপোর্ট পাঠানো হয়েছে')).toBeVisible();
    expect(asked.sent).toEqual([
      { description: 'পাঠান চাপলে কিছু হয় না', language: 'bn', appVersion: expect.any(String) },
    ]);
    expect(asked.photos).toEqual([{ id: NEW_REPORT.id, type: 'image/png' }]);
    for (const link of screen.getAllByRole('link', { name: 'আমার রিপোর্টগুলো দেখুন' }))
      expect(link).toHaveAttribute('href', '/account/problem-reports');
  });

  it('keeps the text and waits for the network while the phone is offline', async () => {
    const asked = serveReports();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    openForm();
    const field = await screen.findByRole('textbox', { name: /কী সমস্যা হয়েছে/ });
    await user.type(field, 'তালিকা খুলছে না');
    expect(screen.getByText('রিপোর্ট পাঠাতে নেটওয়ার্ক লাগবে')).toBeVisible();
    expect(screen.getByRole('button', { name: 'পাঠান' })).toBeDisabled();
    expect(field).toHaveValue('তালিকা খুলছে না');
    // the network comes back: the same text goes
    onLine.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'পাঠান' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'পাঠান' }));
    await screen.findByText('রিপোর্ট পাঠানো হয়েছে');
    expect(asked.sent).toEqual([expect.objectContaining({ description: 'তালিকা খুলছে না' })]);
  });

  it('names the page it was opened on, as a path of the app only', () => {
    expect(cameFrom({ from: '/my-projects/abc/distribution?tab=2#x' })).toBe(
      '/my-projects/abc/distribution',
    );
    expect(cameFrom({ from: '/report-problem' })).toBeUndefined();
    expect(cameFrom({ from: '//evil.example/x' })).toBeUndefined();
    expect(cameFrom({ from: 'https://evil.example' })).toBeUndefined();
    expect(cameFrom(null)).toBeUndefined();
  });
});

describe('my problem reports', () => {
  it('shows each report with its status and the reply, without accessibility violations', async () => {
    serveReports({ mine: [NEW_REPORT, RESOLVED_REPORT] });
    const { container } = renderApp(<MyReportsPage />, 'bn', {
      path: '/account/problem-reports',
    });
    const table = await screen.findByRole('table', { name: 'আমার রিপোর্টের তালিকা' });
    const resolved = (
      await within(table).findByRole('rowheader', { name: /আবেদনের তালিকা খুলছে না/ })
    ).closest('tr') as HTMLElement;
    expect(within(resolved).getByText('সমাধান হয়েছে')).toBeVisible();
    expect(resolved).toHaveTextContent('অ্যাপের নতুন সংস্করণে ঠিক করা হয়েছে। একবার রিফ্রেশ করুন।');
    const fresh = (
      await within(table).findByRole('rowheader', { name: /পাঠান চাপলে কিছু হয় না/ })
    ).closest('tr') as HTMLElement;
    expect(within(fresh).getByText('নতুন')).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it('leads to the report page while there is none', async () => {
    serveReports({ mine: [] });
    renderApp(<MyReportsPage />, 'en', { path: '/account/problem-reports' });
    expect(await screen.findByText('You have not sent a report yet')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Report a problem' })).toHaveAttribute(
      'href',
      '/report-problem',
    );
  });
});
