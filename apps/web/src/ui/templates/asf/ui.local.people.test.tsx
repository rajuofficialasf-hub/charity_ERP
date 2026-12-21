// @vitest-environment jsdom
// The people and profile pieces this app added to the asf template (listed in local.json): the icon
// tile, the person cell, the copy button, the profile banner, its sections and the contact list.
import '@testing-library/jest-dom/vitest';

import type { ReactNode } from 'react';

import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi, it, expect, describe, afterEach, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';

import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';
import { Avatar, IconTile, UiProvider, CopyButton, PersonCell, ContactList, ProfileBanner, ProfileSection } from './index';

beforeEach(() => stubWidth(false));

afterEach(() => {
  cleanup();
  resetPage();
});

function renderInApp(ui: ReactNode) {
  const router = createMemoryRouter(
    [
      { path: '/volunteers/7', element: <h1>Amina&apos;s profile</h1> },
      { path: '*', element: ui },
    ],
    { initialEntries: ['/'] }
  );
  return render(
    <UiProvider>
      <RouterProvider router={router} />
    </UiProvider>
  );
}

/** A clipboard that accepts or refuses what is written to it. */
function stubClipboard(works: boolean) {
  const writeText = vi.fn(() => (works ? Promise.resolve() : Promise.reject(new Error('denied'))));
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('the icon tile and the person cell', () => {
  it('shows a person as their initial, hidden from screen readers beside their name', () => {
    const { container } = render(
      <UiProvider>
        <IconTile name="amina Khatun" tone="primary" />
      </UiProvider>
    );
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container).toHaveTextContent('A');
  });

  it('names the row by a link to the person, with a quiet second line', async () => {
    const user = userEvent.setup();
    renderInApp(<PersonCell name="Amina Khatun" to="/volunteers/7" secondary="VOL-0007" />);
    expect(screen.getByText('VOL-0007')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Amina Khatun' }));
    expect(await screen.findByRole('heading', { name: "Amina's profile" })).toBeInTheDocument();
  });

  it('shows the name as text without a page to open', () => {
    renderInApp(<PersonCell name="Rahim Uddin" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Rahim Uddin')).toBeInTheDocument();
  });
});

describe('the copy button', () => {
  it('copies the value and says so', async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard(true);
    render(
      <UiProvider>
        <CopyButton value="1990123456789" label="NID" />
      </UiProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Copy NID' }));
    expect(writeText).toHaveBeenCalledWith('1990123456789');
    expect(await screen.findByText('NID copied')).toBeInTheDocument();
  });

  it('says when it could not copy', async () => {
    const user = userEvent.setup();
    stubClipboard(false);
    render(
      <UiProvider>
        <CopyButton value="x" label="Mobile" />
      </UiProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Copy Mobile' }));
    expect(await screen.findByText('Mobile could not be copied')).toBeInTheDocument();
  });
});

describe('the profile banner', () => {
  it('heads the page with the name, reads the facts and names the action panel', () => {
    stubClipboard(true);
    render(
      <UiProvider>
        <ProfileBanner
          name="Amina Khatun"
          status={<span>Approved</span>}
          facts={[
            { id: 'nid', label: 'NID', value: '1990123456789', display: '1990 1234 5678 9', copy: true, icon: 'id-card' },
            { id: 'area', label: 'Area', value: 'Mirpur, Dhaka', prominent: true },
            { id: 'district', label: 'District', value: 'Dhaka', showLabel: true },
            { id: 'gender', label: 'Gender', value: 'Female' },
          ]}
          actions={<button type="button">Download PDF</button>}
          dangerAction={<button type="button">Block</button>}
        />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Amina Khatun' })).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    const [line, band] = screen.getAllByRole('list');
    // the short line under the name: the label written only where asked, otherwise read out
    const said = within(line!).getAllByRole('listitem');
    expect(said[0]).toHaveTextContent('District: Dhaka');
    expect(said[1]).toHaveTextContent('Gender: Female');
    expect(within(said[1]!).getByText('Female')).toBeVisible();
    // the band: each key fact under its label, a number shown in groups and copied whole
    const facts = within(band!).getAllByRole('listitem');
    expect(facts[0]).toHaveTextContent('NID');
    expect(facts[0]).toHaveTextContent('1990 1234 5678 9');
    expect(within(facts[0]!).getByRole('button', { name: 'Copy NID' })).toBeInTheDocument();
    expect(facts[1]).toHaveTextContent('AreaMirpur, Dhaka');
    expect(within(facts[1]!).queryByRole('button')).toBeNull();
    const actions = within(screen.getByRole('region', { name: 'Actions' }));
    expect(actions.getAllByRole('button').map((b) => b.textContent)).toEqual(['Download PDF', 'Block']);
  });

  it('copies the number itself, not the groups it shows', async () => {
    const writeText = stubClipboard(true);
    render(
      <UiProvider>
        <ProfileBanner name="Amina Khatun" facts={[{ id: 'nid', label: 'NID', value: '1990123456789', display: '1990 1234 5678 9', copy: true }]} />
      </UiProvider>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Copy NID' }));
    expect(writeText).toHaveBeenCalledWith('1990123456789');
  });

  it('draws a compact banner with the same person, state and facts, for a panel beside a list', () => {
    const { container } = render(
      <UiProvider>
        <ProfileBanner compact name="Amina Khatun" headingLevel={2} status={<span>Approved</span>} facts={[{ id: 'no', label: 'Number', value: 'WC-2026-00012' }]} />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Amina Khatun' })).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('Number: WC-2026-00012');
    expect(container.querySelector('[data-compact]')).not.toBeNull();
  });

  it('keeps the photo beside the name and each key fact on one line on a phone', () => {
    stubWidth(true);
    const { container } = render(
      <UiProvider>
        <ProfileBanner
          name="Amina Khatun"
          status={<span>Active</span>}
          facts={[
            { id: 'ben', label: 'BEN number', value: 'BEN-0000033', copy: true },
            { id: 'area', label: 'Address', value: 'Savar, Dhaka', prominent: true },
          ]}
          actions={<button type="button">Change contact</button>}
        />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Amina Khatun' })).toBeInTheDocument();
    expect(container.querySelector('[data-phone]')).not.toBeNull();
    // the same facts and the same actions, whatever the width
    const facts = screen.getAllByRole('listitem');
    expect(facts[0]).toHaveTextContent('BEN number');
    expect(facts[0]).toHaveTextContent('BEN-0000033');
    expect(within(facts[0]!).getByRole('button', { name: /BEN number/ })).toBeInTheDocument();
    expect(facts[1]).toHaveTextContent('Savar, Dhaka');
    expect(within(screen.getByRole('region', { name: 'Actions' })).getByRole('button', { name: 'Change contact' })).toBeInTheDocument();
  });

  it('draws the wide banner on a computer', () => {
    const { container } = render(
      <UiProvider>
        <ProfileBanner name="Amina Khatun" facts={[{ id: 'ben', label: 'BEN number', value: 'BEN-0000033', copy: true }]} />
      </UiProvider>
    );
    expect(container.querySelector('[data-phone]')).toBeNull();
  });

  it('keeps the phone form on a computer when the page asks for the narrow banner', () => {
    const { container } = render(
      <UiProvider>
        <ProfileBanner
          narrow
          name="Amina Khatun"
          facts={[{ id: 'ben', label: 'BEN number', value: 'BEN-0000033', copy: true }]}
          actions={<button type="button">Change contact</button>}
        />
      </UiProvider>
    );
    expect(container.querySelector('[data-phone]')).not.toBeNull();
    expect(screen.getByRole('listitem')).toHaveTextContent('BEN-0000033');
    expect(within(screen.getByRole('region', { name: 'Actions' })).getByRole('button', { name: 'Change contact' })).toBeInTheDocument();
  });

  it('takes a lower heading under the page title', () => {
    render(
      <UiProvider>
        <ProfileBanner name="Rahim Uddin" headingLevel={2} />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Rahim Uddin' })).toBeInTheDocument();
  });
});

describe('the profile section', () => {
  it('opens and closes by its title, its edit button beside it', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(
      <UiProvider>
        <ProfileSection title="Contact" icon="phone" action={<button type="button" onClick={onEdit}>Edit contact</button>}>
          <p>01711000000</p>
        </ProfileSection>
      </UiProvider>
    );
    const toggle = screen.getByRole('button', { name: 'Contact' });
    expect(screen.getByRole('heading', { level: 2, name: 'Contact' })).toContainElement(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Contact' })).toHaveTextContent('01711000000');
    await user.click(screen.getByRole('button', { name: 'Edit contact' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('01711000000')).not.toBeVisible();
  });
});

describe('the profile section with a note', () => {
  it('says a short note beside its title, read after the name of the title', () => {
    render(
      <UiProvider>
        <ProfileSection title="Family" icon="users" note="Nothing yet" defaultOpen={false}>
          <p>No member is known.</p>
        </ProfileSection>
      </UiProvider>
    );
    const toggle = screen.getByRole('button', { name: 'Family' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('heading', { level: 2, name: 'Family' })).toContainElement(toggle);
    expect(toggle).toHaveAccessibleDescription('Nothing yet');
    expect(screen.getByText('Nothing yet')).toBeVisible();
    expect(screen.getByText('No member is known.')).not.toBeVisible();
  });
});

describe('the contact list', () => {
  it('reads each contact with its label, its action and a copy button', () => {
    stubClipboard(true);
    render(
      <UiProvider>
        <ContactList
          items={[
            { id: 'mobile', icon: 'phone', label: 'Mobile', value: '01711000000', href: 'tel:01711000000', actionLabel: 'Call', copy: true },
            { id: 'whatsapp', icon: 'external', label: 'WhatsApp', value: '01711000000', href: 'https://wa.me/8801711000000', actionLabel: 'Message', external: true },
          ]}
        />
      </UiProvider>
    );
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Mobile');
    expect(within(items[0]!).getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:01711000000');
    expect(within(items[0]!).getByRole('button', { name: 'Copy Mobile' })).toBeInTheDocument();
    const message = within(items[1]!).getByRole('link', { name: /Message/ });
    expect(message).toHaveAttribute('target', '_blank');
    expect(message).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('the people pieces together', () => {
  it.each(['light', 'dark'] as const)('pass axe, %s', async (mode) => {
    window.localStorage.setItem('asf-mode', mode);
    stubClipboard(true);
    const { container } = renderInApp(
      <>
        <ProfileBanner name="Amina Khatun" facts={[{ id: 'nid', label: 'NID', value: '123', copy: true }]} actions={<button type="button">Block</button>} />
        <ProfileSection title="Contact">
          <ContactList items={[{ id: 'm', icon: 'phone', label: 'Mobile', value: '017', href: 'tel:017', actionLabel: 'Call', copy: true }]} />
        </ProfileSection>
        <PersonCell name="Rahim" to="/volunteers/7" secondary="VOL-1" />
        <IconTile icon="users" tone="info" />
      </>
    );
    await expectNoAxeViolations(container);
  });
});

describe('the addresses a page hands over', () => {
  it('makes a link only of a call, a mail, a web page or a path of the app', () => {
    render(
      <UiProvider>
        <ContactList
          items={[
            { id: 'bad', icon: 'external', label: 'Facebook', value: 'x', href: 'javascript:alert(1)', actionLabel: 'Open' },
            { id: 'good', icon: 'external', label: 'Website', value: 'y', href: 'https://example.org', actionLabel: 'Visit' },
          ]}
        />
      </UiProvider>
    );
    expect(screen.queryByRole('link', { name: 'Open' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Visit' })).toHaveAttribute('href', 'https://example.org');
  });

  it('shows no photo from another site and no link out of the app', () => {
    const { container } = renderInApp(<PersonCell name="Amina Khatun" to="https://example.org/x" photo="https://example.org/x.png" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('draws an avatar only from a photo the app made, else the initial', () => {
    const { container } = render(
      <UiProvider>
        <Avatar name="Amina Khatun" src="javascript:alert(1)" />
        <Avatar name="Rahim Uddin" src="data:image/png;base64,iVBORw0KGgo=" />
      </UiProvider>
    );
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute('src', 'data:image/png;base64,iVBORw0KGgo=');
    expect(screen.getByRole('img', { name: 'Amina Khatun' })).toHaveTextContent('A');
  });
});
