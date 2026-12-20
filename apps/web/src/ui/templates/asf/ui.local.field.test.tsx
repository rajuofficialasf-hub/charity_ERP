// @vitest-environment jsdom
// The pieces of a volunteer's field screen this app added to the asf template (listed in
// local.json): the green head with the way back, the page's heading and the day's progress, the
// green main action, and a row of the day's work with its main action and the outcomes beside it.
import type { ReactNode } from 'react';

import '@testing-library/jest-dom/vitest';

import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { it, vi, expect, describe, afterEach, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';

import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';
import { Page, Button, BulkRow, BulkList, LinkButton, UiProvider, FieldHeader } from './index';

beforeEach(() => stubWidth(true));

afterEach(() => {
  cleanup();
  resetPage();
});

function renderInApp(ui: ReactNode) {
  const router = createMemoryRouter(
    [
      { path: '/my-projects/p1', element: <h1>ইফতার বিতরণ 2026</h1> },
      { path: '/my-projects/p1/apply', element: <h1>নতুন আবেদন</h1> },
      { path: '*', element: ui },
    ],
    { initialEntries: ['/today'] }
  );
  return render(
    <UiProvider>
      <RouterProvider router={router} />
    </UiProvider>
  );
}

describe('the head of a field screen', () => {
  it('holds the way back, the heading of the page, the progress of the day and its figures', async () => {
    const user = userEvent.setup();
    const { container } = renderInApp(
      <Page title="আজকের বিতরণ" ownHeader documentTitle={false}>
        <FieldHeader
          title="আজকের বিতরণ"
          back={{ label: 'আমার প্রকল্পে ফিরে যান', to: '/my-projects/p1' }}
          subtitle="বাকি 3 জন"
          progress={{ label: '4 জনের মধ্যে 1 জনের কাজ শেষ', value: 1, max: 4 }}
          facts={[{ label: 'আপনার কাজ', value: 'আবেদন ও বিতরণ' }]}
        />
      </Page>
    );
    // the head carries the one heading of the page: the page draws none of its own
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const head = screen.getByRole('region', { name: 'আজকের বিতরণ' });
    expect(within(head).getByRole('heading', { level: 1, name: 'আজকের বিতরণ' })).toBeInTheDocument();
    expect(within(head).getByText('বাকি 3 জন')).toBeInTheDocument();
    const ring = within(head).getByRole('progressbar', { name: '4 জনের মধ্যে 1 জনের কাজ শেষ' });
    expect(ring).toHaveAttribute('aria-valuenow', '1');
    expect(ring).toHaveAttribute('aria-valuemax', '4');
    expect(ring).toHaveTextContent('1/4');
    expect(within(head).getByText('আপনার কাজ')).toBeInTheDocument();
    expect(within(head).getByText('আবেদন ও বিতরণ')).toBeInTheDocument();
    await expectNoAxeViolations(container);
    await user.click(within(head).getByRole('link', { name: 'আমার প্রকল্পে ফিরে যান' }));
    expect(await screen.findByRole('heading', { name: 'ইফতার বিতরণ 2026' })).toBeInTheDocument();
  });

  it('stands without a ring or figures, and as a second heading under a page that has its own', () => {
    renderInApp(
      <Page title="আমার প্রকল্প" documentTitle={false}>
        <FieldHeader title="ইফতার বিতরণ 2026" headingLevel={2} />
      </Page>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'আমার প্রকল্প' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'ইফতার বিতরণ 2026' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps a full ring when more is done than was planned, and an empty one with nothing planned', () => {
    renderInApp(
      <>
        <FieldHeader title="ক" headingLevel={2} progress={{ label: 'সীমার বেশি', value: 7, max: 5 }} />
        <FieldHeader title="খ" headingLevel={2} progress={{ label: 'কিছু নেই', value: 0, max: 0 }} />
      </>
    );
    expect(screen.getByRole('progressbar', { name: 'সীমার বেশি' })).toHaveAttribute('data-share', '100');
    expect(screen.getByRole('progressbar', { name: 'কিছু নেই' })).toHaveAttribute('data-share', '0');
  });
});

describe('the main action of a field screen', () => {
  it('is a button or a link 52 px tall in the green of the band', async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    renderInApp(
      <>
        <Button variant="field" onClick={save} startIcon="camera">
          পেয়েছেন, ছবি তুলুন
        </Button>
        <LinkButton variant="field" to="/my-projects/p1/apply" startIcon="add" fullWidth>
          নতুন আবেদন
        </LinkButton>
      </>
    );
    const button = screen.getByRole('button', { name: 'পেয়েছেন, ছবি তুলুন' });
    expect(button).toHaveStyle({ minHeight: '52px' });
    await user.click(button);
    expect(save).toHaveBeenCalledTimes(1);
    const link = screen.getByRole('link', { name: 'নতুন আবেদন' });
    expect(link).toHaveStyle({ minHeight: '52px' });
    await user.click(link);
    expect(await screen.findByRole('heading', { name: 'নতুন আবেদন' })).toBeInTheDocument();
  });
});

describe('a row of the day’s work on a field screen', () => {
  it('shows its main action large, two other outcomes beside each other, and the rest in the menu', async () => {
    const user = userEvent.setup();
    const received = vi.fn();
    const absent = vi.fn();
    const later = vi.fn();
    const damaged = vi.fn();
    const { container } = render(
      <UiProvider>
        <BulkList label="আজকের বিতরণ">
          <BulkRow
            title="রহিমা খাতুন"
            meta="IFT-2026-00012 · উত্তরপাড়া"
            quickAction={{ label: 'পেয়েছেন', icon: 'check', onClick: received }}
            sideActions={[
              { id: 'absent', label: 'আসেননি', onSelect: absent },
              { id: 'later', label: 'পরে নেবেন', onSelect: later },
            ]}
            menuActions={[{ id: 'damaged', label: 'মাল নষ্ট', onSelect: damaged }]}
          />
        </BulkList>
      </UiProvider>
    );
    const row = screen.getByRole('listitem');
    const main = within(row).getByRole('button', { name: 'পেয়েছেন' });
    expect(main).toHaveStyle({ minHeight: '52px' });
    await user.click(main);
    expect(received).toHaveBeenCalledTimes(1);
    await user.click(within(row).getByRole('button', { name: 'আসেননি' }));
    expect(absent).toHaveBeenCalledTimes(1);
    await user.click(within(row).getByRole('button', { name: 'পরে নেবেন' }));
    expect(later).toHaveBeenCalledTimes(1);
    await user.click(within(row).getByRole('button', { name: 'More actions: রহিমা খাতুন' }));
    await user.click(screen.getByRole('menuitem', { name: 'মাল নষ্ট' }));
    expect(damaged).toHaveBeenCalledTimes(1);
    await expectNoAxeViolations(container);
  });

  it('keeps a row without other outcomes to its main action alone', () => {
    render(
      <UiProvider>
        <BulkList label="আজকের নির্মাণ">
          <BulkRow title="নুরুল ইসলাম" quickAction={{ label: 'অগ্রগতি লিখুন', icon: 'edit', onClick: () => {} }} />
        </BulkList>
      </UiProvider>
    );
    expect(within(screen.getByRole('listitem')).getAllByRole('button')).toHaveLength(1);
  });
});
