import type { Me } from '@css/shared/auth';
import type { Locale } from '@css/shared/i18n';
import { expectNoAxeViolations } from '@/ui/testing';
import { configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { DHAKA, FIGURES, serveSession, SESSION } from '../../../../test/msw/dashboard';
import { resetClientForTests } from '../../../api/client';
import { ProjectFrame } from '../frame/ProjectFrame';
import { ProjectOverviewPage } from '../ProjectOverviewPage';

// The dashboard of a session on its summary tab, for a reader of it: the figures inside their
// reach and the chosen area, in the decided order, with the area kept in the address.
// Test data only.
const PM: Me = { ...ME, roles: ['program_manager'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };

const open = (search = '', locale: Locale = 'bn') =>
  renderApp(<ProjectFrame />, locale, {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${SESSION}${search}`,
    children: [{ index: true, element: <ProjectOverviewPage /> }],
  });

/** The headings of the page's sections, in the order they stand. */
const sections = () =>
  screen
    .getAllByRole('heading')
    .filter((h) => ['H2', 'H3'].includes(h.tagName) && !h.classList.contains('app-sr-only'))
    .map((h) => h.textContent);

/** A card of the page, found by its heading. */
const card = async (heading: string) =>
  (await screen.findByRole('heading', { name: heading })).closest('.MuiCard-root') as HTMLElement;

// the page draws a section once the reads before it have answered (the session, its figures, then
// each table), so a wait may take longer here than on a page of one read
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  resetClientForTests();
});

describe('the dashboard of a session', () => {
  it('shows its sections in the decided order, without accessibility violations', async () => {
    refreshAs(PM);
    serveSession();
    const { container } = open();
    await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    await screen.findByText('মজুদের হিসাব');
    await screen.findByText('উপকারভোগীর খরচ');
    expect(sections()).toEqual([
      'সেশনের ধাপ',
      'অগ্রগতি',
      'আবেদনের ধাপ',
      'বিতরণ',
      'সতর্কবার্তা',
      'বাজেট',
      'উপকারভোগীর খরচ',
      'স্বেচ্ছাসেবকের পরিচালন খরচ',
      'এলাকা অনুযায়ী',
      'স্বেচ্ছাসেবক',
      'মজুদের হিসাব',
      'প্রকল্পের মূল তথ্য',
    ]);
    // the whole session is the PM's reach: nothing says the figures are of an area
    expect(screen.queryByText('নিচের হিসাব আপনার এলাকার।')).not.toBeInTheDocument();
    expect(screen.queryByText(/বাজেট পুরো সেশনের/)).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
    // the whole page with every section, checked rule by rule
  }, 20_000);

  it('reads the same in English, without accessibility violations', async () => {
    refreshAs(PM);
    serveSession();
    const { container } = open('', 'en');
    expect(await screen.findByRole('heading', { name: 'Applications by stage' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'By area' })).toBeVisible();
    const volunteers = await screen.findByRole('table', { name: 'Volunteers' });
    await within(volunteers).findByRole('rowheader', { name: 'করিম উদ্দিন' });
    await expectNoAxeViolations(container);
  }, 20_000);

  it('tells a reader of a part of the session that the figures below are of their area', async () => {
    refreshAs(RPM);
    serveSession({ figures: { ...FIGURES, reach: 'area' } });
    open();
    expect(await screen.findByText('নিচের হিসাব আপনার এলাকার।')).toBeInTheDocument();
    expect(
      await screen.findByText('বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।'),
    ).toBeInTheDocument();
  });

  it('counts the applications by state, each count opening the list by that state', async () => {
    refreshAs(PM);
    serveSession();
    open();
    const funnel = await card('আবেদনের ধাপ');
    const steps = within(within(funnel).getByRole('list', { name: 'আবেদনের ধাপ' })).getAllByRole(
      'listitem',
    );
    expect(steps.map((li) => li.textContent)).toEqual([
      'যাচাইয়ের অপেক্ষায়3',
      'অফিসে পাঠানো হয়েছে37',
      'পর্যালোচনা চলছে20',
      'অনুমোদনের অপেক্ষায়300',
      'অনুমোদিত200',
      'বাস্তবায়ন চলছে240',
      'সম্পন্ন420',
      'বন্ধ0',
    ]);
    const beside = within(funnel).getByRole('list', { name: 'ধাপের বাইরে' });
    expect(
      within(beside)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['অপেক্ষমাণ তালিকায়12', 'গৃহীত হয়নি8']);
    expect(within(funnel).getByRole('link', { name: 'অফিসে পাঠানো হয়েছে' })).toHaveAttribute(
      'href',
      `/admin/projects/${SESSION}/applications?status=submitted`,
    );
    expect(within(funnel).queryByText('এখনো কোনো আবেদন আসেনি।')).not.toBeInTheDocument();
  });

  it('shows how far the distribution has come', async () => {
    refreshAs(PM);
    serveSession();
    open();
    const distribution = await card('বিতরণ');
    for (const [label, value] of [
      ['অনুমোদিত', '860'],
      ['বিতরণ সম্পন্ন', '420'],
      ['ছবি বাকি', '15'],
      ['অনুপস্থিত বা পরে', '9'],
      ['বিতরণ হয়নি', '4'],
    ])
      expect(within(distribution).getByText(label!).parentElement).toHaveTextContent(value!);
  });

  it('shows a session that does not distribute no distribution and no stock account', async () => {
    refreshAs(PM);
    const asked = serveSession({ figures: { ...FIGURES, distribution: null } });
    open();
    const areas = await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    expect(await within(areas).findByRole('rowheader', { name: 'ঢাকা' })).toBeInTheDocument();
    expect(
      within(areas).queryByRole('columnheader', { name: 'বিতরণ সম্পন্ন' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'বিতরণ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'মজুদের হিসাব' })).not.toBeInTheDocument();
    expect(asked.stock).toBe(0);
  });

  it('shows no budget to a reader the server refuses the account', async () => {
    refreshAs(RPM);
    serveSession({ account: null });
    open();
    await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'বাজেট' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('heading', { name: 'উপকারভোগীর খরচ' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'আবেদনের ধাপ' })).toBeInTheDocument();
  });

  it('says that no application has come yet, above the zeros of an empty session', async () => {
    refreshAs(PM);
    serveSession({
      figures: {
        ...FIGURES,
        applications: 0,
        approved: 0,
        funnel: FIGURES.funnel.map((f) => ({ ...f, count: 0 })),
        waitlisted: 0,
        rejected: 0,
      },
    });
    open();
    const funnel = await card('আবেদনের ধাপ');
    expect(within(funnel).getByText('এখনো কোনো আবেদন আসেনি।')).toBeInTheDocument();
    expect(within(funnel).getAllByRole('listitem')[1]).toHaveTextContent('অফিসে পাঠানো হয়েছে0');
  });

  it('lists the areas and the volunteers with their figures', async () => {
    refreshAs(PM);
    serveSession();
    open();
    const areas = await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    const dhaka = (await within(areas).findByRole('rowheader', { name: 'ঢাকা' })).closest('tr')!;
    expect(
      within(dhaka)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1,200', '700', '510', '260', '30']);
    // an area the session set no target for
    const gazipur = within(areas).getByRole('rowheader', { name: 'গাজীপুর' }).closest('tr')!;
    expect(within(gazipur).getAllByRole('cell')[0]).toHaveTextContent('দেওয়া হয়নি');
    expect(await screen.findByText('সক্রিয় স্বেচ্ছাসেবক 48 জন · দল 7টি')).toBeInTheDocument();
    const volunteers = screen.getByRole('table', { name: 'স্বেচ্ছাসেবক' });
    const karim = (
      await within(volunteers).findByRole('rowheader', { name: 'করিম উদ্দিন' })
    ).closest('tr')!;
    expect(
      within(karim)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['ঢাকা', '50', '41', '30', '01-12-2026']);
  });

  it('reads the next page of the area table by its number', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    const asked = serveSession({ areaTotal: 60 });
    open();
    const areas = await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    await within(areas).findByRole('rowheader', { name: 'ঢাকা' });
    expect(asked.areas).toEqual(['?page=1&limit=25']);
    const frame = areas.closest('.MuiCard-root') as HTMLElement;
    await user.click(within(frame).getByRole('button', { name: /পৃষ্ঠা 2|2/ }));
    await waitFor(() => expect(asked.areas).toContain('?page=2&limit=25'));
  });

  it('narrows the figures to a chosen area, kept in the address, and never the budget', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    const asked = serveSession();
    const { router } = open();
    await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    expect(asked.figures).toEqual(['']);
    const area = screen.getByRole('group', { name: 'এলাকা' });
    await user.click(within(area).getByRole('combobox', { name: /বিভাগ/ }));
    await user.click(await screen.findByRole('option', { name: 'ঢাকা' }));
    await waitFor(() => expect(asked.figures).toContain(`?divisionId=${DHAKA}`));
    await waitFor(() => expect(asked.areas).toContain(`?divisionId=${DHAKA}&page=1&limit=25`));
    await waitFor(() => expect(asked.volunteers).toContain(`?divisionId=${DHAKA}&page=1&limit=25`));
    expect(router.state.location.search).toBe(`?divisionId=${DHAKA}`);
    expect(
      await screen.findByText('বাজেট পুরো সেশনের। এলাকা বাছলে এটি বদলায় না।'),
    ).toBeInTheDocument();
    expect(asked.account).toBe(1);
  });

  it('opens the view an address names, its counts leading to the list of that area', async () => {
    refreshAs(PM);
    const asked = serveSession();
    open(`?divisionId=${DHAKA}`);
    const funnel = await card('আবেদনের ধাপ');
    expect(asked.figures).toEqual([`?divisionId=${DHAKA}`]);
    expect(within(funnel).getByRole('link', { name: 'অনুমোদনের অপেক্ষায়' })).toHaveAttribute(
      'href',
      `/admin/projects/${SESSION}/applications?status=reviewed&divisionId=${DHAKA}`,
    );
  });
});
