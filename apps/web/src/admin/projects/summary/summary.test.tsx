import type { Me } from '@css/shared/auth';
import { expectNoAxeViolations } from '@/ui/testing';
import { configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { COUNTS, SERIES, serveSession, SESSION, SIBLING } from '../../../../test/msw/dashboard';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { ProjectFrame } from '../frame/ProjectFrame';
import { ProjectOverviewPage } from '../ProjectOverviewPage';

// The top of a session's summary tab, which every holder of the overview reads whole: the strip
// of the session's stages, the session among its project's sessions, the whole session's progress
// and, at the end, the facts said once. The server refuses the dashboard below it in these cases.
// Test data only.
const PM: Me = { ...ME, roles: ['program_manager'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const PROCUREMENT: Me = { ...ME, roles: ['procurement_team'] };

const open = () =>
  renderApp(<ProjectFrame />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${SESSION}`,
    children: [{ index: true, element: <ProjectOverviewPage /> }],
  });

/** A card of the page, found by its heading. */
const card = async (heading: string) =>
  (await screen.findByRole('heading', { name: heading })).closest('.MuiCard-root') as HTMLElement;

/** The text of a stat card, found by its label inside a card of the page. */
const stat = (inside: HTMLElement, label: string) =>
  within(inside).getByText(label).parentElement!.textContent;

// the page draws a section once the reads before it have answered (the session, its figures, then
// each table), so a wait may take longer here than on a page of one read
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  resetClientForTests();
});

describe('the top of the summary of a session', () => {
  it('shows the stages, the progress and the facts in this order, without accessibility violations', async () => {
    refreshAs(PM);
    serveSession({ figures: null });
    const { container } = open();
    await screen.findByRole('heading', { name: 'অগ্রগতি' });
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['সেশনের ধাপ', 'অগ্রগতি', 'প্রকল্পের মূল তথ্য']);
    await expectNoAxeViolations(container);
  });

  it('counts the whole session in English digits, the applications leading to their list', async () => {
    refreshAs(RPM);
    serveSession({ figures: null });
    open();
    const progress = await card('অগ্রগতি');
    expect(within(progress).getByText('পুরো সেশন')).toBeInTheDocument();
    expect(stat(progress, 'লক্ষ্য')).toContain('2,000');
    expect(stat(progress, 'অনুমোদিত')).toContain('860');
    expect(stat(progress, 'বিতরণ সম্পন্ন')).toContain('420');
    const applications = within(progress).getByRole('link', { name: /আবেদন/ });
    expect(applications).toHaveTextContent('1,240');
    expect(applications).toHaveAttribute('href', `/admin/projects/${SESSION}/applications`);
  });

  it('calls the completed work distributed only on a session that distributes', async () => {
    refreshAs(PM);
    serveSession({ figures: null, project: { workflowKey: 'construction' } });
    open();
    const progress = await card('অগ্রগতি');
    expect(stat(progress, 'কাজ সম্পন্ন')).toContain('420');
    expect(within(progress).queryByText('বিতরণ সম্পন্ন')).not.toBeInTheDocument();
    expect(
      within(progress).getByRole('progressbar', { name: 'অনুমোদিতের বিপরীতে কাজ সম্পন্ন' }),
    ).toBeInTheDocument();
  });

  it('calls the completed work of a Qurbani session distributed, as its meat is given out', async () => {
    refreshAs(PM);
    serveSession({ figures: null, project: { workflowKey: 'qurbani' } });
    open();
    const progress = await card('অগ্রগতি');
    expect(stat(progress, 'বিতরণ সম্পন্ন')).toContain('420');
  });

  it('draws the approved against the target and the distributed against the approved', async () => {
    refreshAs(PM);
    serveSession({ figures: null });
    open();
    const approved = await screen.findByRole('progressbar', { name: 'লক্ষ্যের বিপরীতে অনুমোদিত' });
    expect(approved).toHaveAttribute('aria-valuenow', '860');
    expect(approved).toHaveAttribute('aria-valuemax', '2000');
    const done = screen.getByRole('progressbar', { name: 'অনুমোদিতের বিপরীতে বিতরণ সম্পন্ন' });
    expect(done).toHaveAttribute('aria-valuenow', '420');
    expect(done).toHaveAttribute('aria-valuemax', '860');
  });

  it('says every fact once, in the card at the end', async () => {
    refreshAs(PM);
    serveSession({ figures: null });
    open();
    const facts = await card('প্রকল্পের মূল তথ্য');
    for (const label of [
      'কোড',
      'সময়কাল',
      'প্রোগ্রাম',
      'ওয়ার্কফ্লো',
      'আবেদনের সময়সীমা',
      'প্রতি স্বেচ্ছাসেবকের আবেদন সীমা',
    ])
      expect(await within(facts).findByText(label)).toBeInTheDocument();
    expect(within(facts).getByText('হিউম্যানিটেরিয়ান প্রোগ্রাম')).toBeInTheDocument();
    expect(within(facts).getByText('৳ 30,00,000')).toBeInTheDocument();
    expect(screen.getAllByText('প্রতি স্বেচ্ছাসেবকের আবেদন সীমা')).toHaveLength(1);
    expect(screen.getAllByText('সময়কাল')).toHaveLength(1);
  });

  it('keeps the top part alone for a reader the server refuses the dashboard', async () => {
    refreshAs(PM);
    const asked = serveSession({ figures: null });
    open();
    await card('অগ্রগতি');
    await screen.findByRole('heading', { name: 'প্রকল্পের মূল তথ্য' });
    expect(asked.figures).toHaveLength(1);
    for (const heading of [
      'আবেদনের ধাপ',
      'বাজেট',
      'এলাকা অনুযায়ী',
      'স্বেচ্ছাসেবক',
      'মজুদের হিসাব',
    ])
      expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'এলাকা' })).not.toBeInTheDocument();
    expect(asked.account).toBe(0);
    expect(asked.areas).toHaveLength(0);
    expect(asked.stock).toBe(0);
  });

  it('shows the Procurement Team the stages and the facts, and reads no count for it', async () => {
    refreshAs(PROCUREMENT);
    const asked = serveSession();
    open();
    expect(await screen.findByRole('list', { name: 'সেশনের ধাপ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'প্রকল্পের মূল তথ্য' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'অগ্রগতি' })).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'বাজেট' })).not.toBeInTheDocument();
    expect(asked).toMatchObject({ summary: 0, account: 0, stock: 0, figures: [] });
  });

  it('shows a draft its stages and its facts only', async () => {
    refreshAs(PM);
    const asked = serveSession({ project: { status: 'draft', activatedAt: null } });
    open();
    const strip = await screen.findByRole('list', { name: 'সেশনের ধাপ' });
    expect(within(strip).getAllByRole('listitem')[0]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('heading', { name: 'প্রকল্পের মূল তথ্য' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'অগ্রগতি' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'আবেদনের ধাপ' })).not.toBeInTheDocument();
    expect(asked.figures).toHaveLength(0);
  });

  it('marks the stage of an active session inside its window, with the days left', async () => {
    refreshAs(PM);
    serveSession({ figures: null });
    open();
    const strip = await screen.findByRole('list', { name: 'সেশনের ধাপ' });
    const stages = within(strip).getAllByRole('listitem');
    expect(stages.map((li) => li.firstChild?.textContent)).toEqual([
      'খসড়া',
      'আবেদন গ্রহণ',
      'আবেদন শেষ',
      'বন্ধ হচ্ছে',
      'বন্ধ',
    ]);
    expect(stages[1]).toHaveAttribute('aria-current', 'step');
    expect(stages[1]).toHaveTextContent('01-01-2020 – 31-12-2099');
    expect(await screen.findByText('আবেদনের আর 45 দিন বাকি')).toBeInTheDocument();
  });

  it('says when the window has not opened yet, and draws no bar against a target not set', async () => {
    refreshAs(PM);
    serveSession({
      figures: null,
      project: { applyFrom: '2099-01-01', targetBeneficiaries: null },
      counts: { ...COUNTS, target: null },
    });
    open();
    const strip = await screen.findByRole('list', { name: 'সেশনের ধাপ' });
    expect(within(strip).getAllByRole('listitem')[1]).toHaveTextContent('শুরু হবে 01-01-2099');
    const progress = await card('অগ্রগতি');
    expect(stat(progress, 'লক্ষ্য')).toContain('দেওয়া হয়নি');
    expect(
      screen.queryByRole('progressbar', { name: 'লক্ষ্যের বিপরীতে অনুমোদিত' }),
    ).not.toBeInTheDocument();
  });

  it('marks a session past its window and a closed one, with its close date', async () => {
    refreshAs(PM);
    serveSession({
      figures: null,
      project: { applyTo: '2020-12-31' },
      counts: { ...COUNTS, daysLeft: null },
    });
    const first = open();
    let strip = await screen.findByRole('list', { name: 'সেশনের ধাপ' });
    expect(within(strip).getAllByRole('listitem')[2]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByText(/দিন বাকি/)).not.toBeInTheDocument();
    first.unmount();
    serveSession({
      figures: null,
      project: { status: 'closed', applyTo: '2020-12-31', closedAt: '2027-07-31T10:00:00Z' },
      counts: { ...COUNTS, daysLeft: null },
    });
    open();
    strip = await screen.findByRole('list', { name: 'সেশনের ধাপ' });
    const closed = within(strip).getAllByRole('listitem')[4]!;
    expect(closed).toHaveAttribute('aria-current', 'step');
    expect(closed).toHaveTextContent('31-07-2027');
  });

  it('keeps the stages and the facts when the counts cannot be read, and offers to try again', async () => {
    refreshAs(PM);
    serveSession({ figures: null });
    server.use(
      http.get(`*/api/v1/projects/${SESSION}/summary`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'permission.denied',
              messageKey: 'errors.permission.denied',
              message: 'অনুমতি নেই',
              requestId: 'req_c',
            },
          },
          { status: 403 },
        ),
      ),
    );
    open();
    expect(await screen.findByRole('button', { name: 'আবার চেষ্টা করুন' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'প্রকল্পের মূল তথ্য' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'সেশনের ধাপ' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('says one day is left on the day before the window closes', async () => {
    refreshAs(PM);
    serveSession({ figures: null, counts: { ...COUNTS, daysLeft: 1 } });
    open();
    expect(await screen.findByText('আবেদনের আর 1 দিন বাকি')).toBeInTheDocument();
  });

  it('says a cancelled session has no stages', async () => {
    refreshAs(PM);
    serveSession({ figures: null, project: { status: 'cancelled' } });
    open();
    expect(
      await screen.findByText('এই সেশন বাতিল হয়েছে, তাই এর কোনো ধাপ নেই।'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'সেশনের ধাপ' })).not.toBeInTheDocument();
  });

  it('offers the sessions of the same project the reader may open, and opens the chosen one', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    const session = (id: string, label: string, canOpen: boolean) => ({
      id,
      year: Number(label.slice(0, 4)),
      sessionLabel: label,
      periodFrom: `${label.slice(0, 4)}-06`,
      periodTo: `${Number(label.slice(0, 4)) + 1}-07`,
      status: 'active',
      applications: 0,
      approved: 0,
      canOpen,
    });
    serveSession({
      figures: null,
      sessions: [
        session(SESSION, '2026-27', true),
        session(SIBLING, '2025-26', true),
        session(SERIES, '2024-25', false),
      ],
    });
    // the other session is not served here: opening it is all this case reads
    server.use(
      http.get(`*/api/v1/projects/${SIBLING}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'not_found',
              messageKey: 'errors.not_found',
              message: 'নেই',
              requestId: 'r',
            },
          },
          { status: 404 },
        ),
      ),
    );
    const { router } = open();
    const select = await screen.findByRole('combobox', { name: 'সেশন' });
    expect(select).toHaveTextContent('2026-27');
    await user.click(select);
    expect(screen.queryByRole('option', { name: '2024-25' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: '2025-26' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/projects/${SIBLING}`));
  });
});
