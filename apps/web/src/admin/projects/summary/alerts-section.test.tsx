import type { Me } from '@css/shared/auth';
import { configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expectNoAxeViolations } from '@/ui/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { ME, refreshAs, renderApp } from '../../../../test/auth';
import { PERSON, serveAlerts, UNBALANCED, WAITING } from '../../../../test/msw/alerts';
import { DHAKA, serveSession, SESSION } from '../../../../test/msw/dashboard';
import { server } from '../../../../test/msw/server';
import { resetClientForTests } from '../../../api/client';
import { ProjectFrame } from '../frame/ProjectFrame';
import { ProjectOverviewPage } from '../ProjectOverviewPage';

// The open alerts of a session on its dashboard, for a reader of the session's alerts: what each
// found, where and since when, and the close by hand with a comment. Test data only.
const PM: Me = { ...ME, roles: ['program_manager'] };
const RPM: Me = { ...ME, roles: ['regional_program_manager'] };
const EXECUTIVE: Me = { ...ME, roles: ['project_executive'] };

const open = (hash = '') =>
  renderApp(<ProjectFrame />, 'bn', {
    path: '/admin/projects/:projectId',
    initialPath: `/admin/projects/${SESSION}${hash}`,
    children: [{ index: true, element: <ProjectOverviewPage /> }],
  });

/** The alerts card of the page. */
const section = async () =>
  (await screen.findByRole('heading', { name: 'সতর্কবার্তা' })).closest(
    '.MuiCard-root',
  ) as HTMLElement;

/** The block of the alert of a kind, inside the card. */
const alertOf = async (card: HTMLElement, kind: string) =>
  (await within(card).findByText(kind)).closest('li') as HTMLElement;

// the section follows the session and its figures, so a wait may take longer than on a page of
// one read
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  resetClientForTests();
});
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

describe("a session's alerts on its dashboard", () => {
  it('lists the open alerts with what each found, where and since when', async () => {
    refreshAs(PM);
    serveSession();
    const asked = serveAlerts();
    open();
    const card = await section();
    const list = await within(card).findByRole('list', { name: 'সতর্কবার্তা' });
    expect(
      within(list).getAllByText(
        /^(মালের হিসাব মেলেনি|রিভিউয়ের অপেক্ষায় আবেদন|একই পরিচয়ে বারবার চেষ্টা)$/,
      ),
    ).toHaveLength(3);
    expect(asked.session).toEqual(['?status=open&page=1&limit=25']);

    const unbalanced = await alertOf(card, 'মালের হিসাব মেলেনি');
    expect(unbalanced).toHaveTextContent('প্রকল্প বন্ধের সময় মালের হিসাব মেলেনি। গরমিল 5।');
    expect(unbalanced).toHaveTextContent('পুরো সেশন');
    expect(unbalanced).toHaveTextContent('আজ থেকে');

    // waiting applications open their list, in the alert's area
    const waiting = await alertOf(card, 'রিভিউয়ের অপেক্ষায় আবেদন');
    expect(
      within(waiting).getByRole('link', {
        name: '12টি আবেদন 7 দিনের বেশি রিভিউয়ের অপেক্ষায় আছে।',
      }),
    ).toHaveAttribute(
      'href',
      `/admin/projects/${SESSION}/applications?status=submitted&divisionId=${DHAKA}`,
    );
    expect(waiting).toHaveTextContent('এলাকা: ঢাকা');
    expect(waiting).toHaveTextContent('3 দিন ধরে');

    // repeated attempts name the volunteer and the people, each leading to the profile
    const attempts = await alertOf(card, 'একই পরিচয়ে বারবার চেষ্টা');
    expect(attempts).toHaveTextContent(
      '3 বার এমন ব্যক্তির আবেদন করতে চেয়েছেন, যাঁর পরিচয় আগে থেকেই আছে।',
    );
    expect(attempts).toHaveTextContent('স্বেচ্ছাসেবক: করিম উদ্দিন');
    const people = within(attempts).getByRole('list', { name: 'যাঁদের আবেদন করতে চেয়েছেন' });
    expect(within(people).getByRole('link', { name: 'BEN-000123 · রহিমা বেগম' })).toHaveAttribute(
      'href',
      `/admin/beneficiaries/${PERSON}`,
    );

    // the list across the sessions opens at this session
    expect(within(card).getByRole('link', { name: 'সব সতর্কবার্তা' })).toHaveAttribute(
      'href',
      `/admin/alerts?projectId=${SESSION}`,
    );
  });

  it('has no accessibility violations', async () => {
    refreshAs(PM);
    serveSession();
    serveAlerts();
    const { container } = open();
    await alertOf(await section(), 'একই পরিচয়ে বারবার চেষ্টা');
    await screen.findByText('মজুদের হিসাব');
    await expectNoAxeViolations(container);
  });

  it('comes into view when the address ends at the alerts, as a notice leads there', async () => {
    const shown = vi.fn();
    // the test's document has no scrolling of its own
    Element.prototype.scrollIntoView = function (this: Element) {
      shown(this.id);
    };
    refreshAs(PM);
    serveSession();
    serveAlerts();
    open('#alerts');
    await alertOf(await section(), 'মালের হিসাব মেলেনি');
    await waitFor(() => expect(shown).toHaveBeenCalledWith('alerts'));
  });

  it('stays where the page is when the address names no part of it', async () => {
    const shown = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      shown(this.id);
    };
    refreshAs(PM);
    serveSession();
    serveAlerts();
    open();
    await alertOf(await section(), 'মালের হিসাব মেলেনি');
    expect(shown).not.toHaveBeenCalledWith('alerts');
  });

  it('says that no alert is open', async () => {
    refreshAs(PM);
    serveSession();
    open();
    const card = await section();
    expect(await within(card).findByText('খোলা সতর্কবার্তা নেই')).toBeInTheDocument();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
  });

  it('says how many more alerts the list holds', async () => {
    refreshAs(PM);
    serveSession();
    serveAlerts({ total: 30 });
    open();
    const card = await section();
    expect(await within(card).findByText('আরও 27টি সতর্কবার্তা তালিকায় আছে।')).toBeInTheDocument();
  });

  it('offers the close only where the server lets this reader close', async () => {
    refreshAs(RPM);
    serveSession();
    serveAlerts({ open: [{ ...UNBALANCED, mayClose: false }, WAITING] });
    open();
    const card = await section();
    await alertOf(card, 'মালের হিসাব মেলেনি');
    expect(within(card).queryByRole('button', { name: 'বন্ধ করুন' })).not.toBeInTheDocument();
  });

  it('closes an alert with a comment, on the version it was read at', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    serveSession();
    const asked = serveAlerts();
    open();
    const card = await section();
    const unbalanced = await alertOf(card, 'মালের হিসাব মেলেনি');
    // only the alert about something that happened carries a close
    expect(within(card).getAllByRole('button', { name: 'বন্ধ করুন' })).toHaveLength(1);
    await user.click(within(unbalanced).getByRole('button', { name: 'বন্ধ করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'সতর্কবার্তা বন্ধ করুন' });
    expect(dialog).toHaveTextContent('মালের হিসাব মেলেনি: প্রকল্প বন্ধের সময় মালের হিসাব মেলেনি।');
    const confirm = within(dialog).getByRole('button', { name: 'বন্ধ করুন' });
    // no close without a comment
    expect(confirm).toBeDisabled();
    await user.type(
      within(dialog).getByRole('textbox', { name: /মন্তব্য/ }),
      ' গুনে মেলানো হয়েছে ',
    );
    await user.click(confirm);
    expect(await within(card).findByText('সতর্কবার্তা বন্ধ হয়েছে')).toBeInTheDocument();
    expect(asked.closes).toEqual([
      { id: UNBALANCED.id, ifMatch: UNBALANCED.version, comment: 'গুনে মেলানো হয়েছে' },
    ]);
    await waitFor(() =>
      expect(within(card).queryByText('মালের হিসাব মেলেনি')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(within(card).getByText('রিভিউয়ের অপেক্ষায় আবেদন')).toBeInTheDocument();
  });

  it('reads the alerts again when the one to close has changed in the meantime', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    serveSession();
    const asked = serveAlerts({ closeRefusal: 412 });
    open();
    const card = await section();
    const unbalanced = await alertOf(card, 'মালের হিসাব মেলেনি');
    await user.click(within(unbalanced).getByRole('button', { name: 'বন্ধ করুন' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'সতর্কবার্তা বন্ধ করুন' });
    await user.type(within(dialog).getByRole('textbox', { name: /মন্তব্য/ }), 'মিলেছে');
    await user.click(within(dialog).getByRole('button', { name: 'বন্ধ করুন' }));
    expect(
      await within(card).findByText(
        'সতর্কবার্তাটি এর মধ্যে বদলে গেছে। তালিকা নতুন করে আনা হয়েছে।',
      ),
    ).toBeInTheDocument();
    expect(asked.session).toHaveLength(2);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(within(card).queryByText('সতর্কবার্তা বন্ধ হয়েছে')).not.toBeInTheDocument();
  });

  it('reads the alerts again after the session is closed, which may open some', async () => {
    const user = userEvent.setup();
    refreshAs(PM);
    serveSession({ project: { status: 'closing' } });
    const asked = serveAlerts({ open: [] });
    server.use(
      http.post(`*/api/v1/projects/${SESSION}/close`, () =>
        HttpResponse.json({ data: {}, meta: {} }),
      ),
    );
    open();
    const card = await section();
    await within(card).findByText('খোলা সতর্কবার্তা নেই');
    expect(asked.session).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^কারণ/ }), 'কাজ শেষ');
    await user.click(within(dialog).getByRole('button', { name: 'প্রকল্প বন্ধ করুন' }));
    await waitFor(() => expect(asked.session).toHaveLength(2));
  });

  it('shows no alerts to a reader of the dashboard who does not read alerts', async () => {
    refreshAs(EXECUTIVE);
    serveSession();
    const asked = serveAlerts();
    open();
    await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    expect(screen.queryByRole('heading', { name: 'সতর্কবার্তা' })).not.toBeInTheDocument();
    expect(asked.session).toEqual([]);
  });

  it('shows no section to a reader the server refuses the alerts', async () => {
    refreshAs(RPM);
    serveSession({ alerts: null });
    open();
    await screen.findByRole('table', { name: 'এলাকা অনুযায়ী' });
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'সতর্কবার্তা' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'আবেদনের ধাপ' })).toBeInTheDocument();
  });
});
