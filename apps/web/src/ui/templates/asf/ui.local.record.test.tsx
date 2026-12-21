// @vitest-environment jsdom
// The record header and the link tabs this app added to the asf template (listed in local.json):
// the head of a record's page with its picture, state, facts, description and actions, and a row
// of tabs that are links to the record's pages.
import '@testing-library/jest-dom/vitest';

import type { ReactNode } from 'react';

import { useState } from 'react';

import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi, it, expect, describe, afterEach, beforeEach } from 'vitest';
import { render, screen, within, cleanup, fireEvent } from '@testing-library/react';

import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';
import { Chip, Button, LinkTabs, UiProvider, RecordHeader } from './index';

beforeEach(() => stubWidth(false));

afterEach(() => {
  cleanup();
  resetPage();
});

function renderInApp(ui: ReactNode, at = '/projects/7') {
  const router = createMemoryRouter(
    [
      { path: '/projects/7/applications', element: <h2>Applications page</h2> },
      { path: '*', element: ui },
    ],
    { initialEntries: [at] }
  );
  return render(
    <UiProvider>
      <RouterProvider router={router} />
    </UiProvider>
  );
}

const FACTS = [
  { id: 'session', label: 'সেশন', value: '2025', icon: 'calendar' as const },
  { id: 'code', label: 'কোড', value: 'WNT', icon: 'hash' as const },
  { id: 'program', label: 'প্রোগ্রাম', value: 'হিউম্যানিটেরিয়ান প্রোগ্রাম' },
];

function Header({ compact = false }: { compact?: boolean }) {
  return (
    <RecordHeader
      title="শীতবস্ত্র বিতরণ 2025"
      media={<svg data-testid="cover" />}
      status={<Chip tone="warning">বন্ধ হচ্ছে</Chip>}
      facts={FACTS}
      description="শীতকালে অসহায় মানুষের মাঝে শীতবস্ত্র বিতরণ।"
      actions={<Button variant="secondary">সম্পাদনা</Button>}
      actionsLabel="প্রকল্পের কাজ"
      compact={compact}
      footer={<p>tabs here</p>}
    />
  );
}

describe('the record header', () => {
  it('names the record as the page heading, beside its state, facts, description and actions', async () => {
    const { container } = render(
      <UiProvider>
        <Header />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ 2025' })).toBeInTheDocument();
    expect(screen.getByText('বন্ধ হচ্ছে')).toBeInTheDocument();
    // each fact is read with its label, though only the value shows
    const facts = screen.getByRole('list');
    expect(within(facts).getAllByRole('listitem')).toHaveLength(3);
    expect(facts).toHaveTextContent('সেশন: 2025');
    expect(facts).toHaveTextContent('কোড: WNT');
    expect(screen.getByText('শীতকালে অসহায় মানুষের মাঝে শীতবস্ত্র বিতরণ।')).toBeInTheDocument();
    const actions = screen.getByRole('region', { name: 'প্রকল্পের কাজ' });
    expect(within(actions).getByRole('button', { name: 'সম্পাদনা' })).toBeInTheDocument();
    // the picture stands beside the name, so it is hidden from screen readers
    expect(screen.getByTestId('cover').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText('tabs here')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('keeps the name, the state and the actions in its compact form, without the description', () => {
    render(
      <UiProvider>
        <Header compact />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'শীতবস্ত্র বিতরণ 2025' })).toBeInTheDocument();
    expect(screen.getByText('বন্ধ হচ্ছে')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'সম্পাদনা' })).toBeInTheDocument();
    expect(screen.queryByText('শীতকালে অসহায় মানুষের মাঝে শীতবস্ত্র বিতরণ।')).not.toBeInTheDocument();
  });

  it('reaches its actions by the keyboard', async () => {
    const user = userEvent.setup();
    render(
      <UiProvider>
        <Header />
      </UiProvider>
    );
    await user.tab();
    expect(screen.getByRole('button', { name: 'সম্পাদনা' })).toHaveFocus();
  });

  it('draws no empty picture box and no fact list when it has neither', () => {
    const { container } = render(
      <UiProvider>
        <RecordHeader title="নতুন প্রকল্প" headingLevel={2} />
      </UiProvider>
    );
    expect(screen.getByRole('heading', { level: 2, name: 'নতুন প্রকল্প' })).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});

const TABS = [
  { to: '/projects/7', label: 'সারসংক্ষেপ', icon: 'home' as const, current: true },
  { to: '/projects/7/applications', label: 'আবেদন', icon: 'clipboard' as const },
  { to: '/projects/7/reports', label: 'রিপোর্ট' },
];

describe('the link tabs', () => {
  it('lists the record’s pages as links in a named navigation, the current one marked', async () => {
    const { container } = renderInApp(<LinkTabs label="প্রকল্পের অংশ" items={TABS} />);
    const nav = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['সারসংক্ষেপ', 'আবেদন', 'রিপোর্ট']);
    expect(within(nav).getByRole('link', { name: 'সারসংক্ষেপ' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'আবেদন' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'আবেদন' })).toHaveAttribute('href', '/projects/7/applications');
    await expectNoAxeViolations(container);
  });

  it('leaves out a tab whose address is not a path of this app', () => {
    renderInApp(
      <LinkTabs
        label="প্রকল্পের অংশ"
        items={[...TABS, { to: '//elsewhere.example/x', label: 'বাইরে' }, { to: 'javascript:alert(1)', label: 'স্ক্রিপ্ট' }]}
      />
    );
    const nav = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['সারসংক্ষেপ', 'আবেদন', 'রিপোর্ট']);
  });

  it('scrolls the row, not the page, to keep the current tab in view', () => {
    // jsdom lays nothing out, so the row and the current link get the sizes a phone would give
    const kept = new Map<string, PropertyDescriptor | undefined>();
    const sizes = (name: string, value: (el: HTMLElement) => number) => {
      kept.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get() { return value(this as HTMLElement); } });
    };
    sizes('clientWidth', (el) => (el.tagName === 'UL' ? 300 : 0));
    sizes('offsetWidth', (el) => (el.tagName === 'A' ? 100 : 0));
    sizes('offsetLeft', (el) => (el.textContent === 'রিপোর্ট' ? 500 : 0));
    const page = vi.spyOn(window, 'scrollTo');
    try {
      renderInApp(
        <LinkTabs label="প্রকল্পের অংশ" items={TABS.map((tab) => ({ ...tab, current: tab.label === 'রিপোর্ট' }))} />
      );
      const row = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' }).querySelector('ul')!;
      // the current tab in the middle of the row: 500 - (300 - 100) / 2
      expect(row.scrollLeft).toBe(400);
      expect(page).not.toHaveBeenCalled();
    } finally {
      for (const [name, descriptor] of kept) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    }
  });

  it('says on which side of the row more tabs wait', () => {
    // a row 300 px wide that holds 700 px of tabs
    const kept = new Map<string, PropertyDescriptor | undefined>();
    const sizes = (name: string, value: (el: HTMLElement) => number) => {
      kept.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get() { return value(this as HTMLElement); } });
    };
    sizes('clientWidth', (el) => (el.tagName === 'UL' ? 300 : 0));
    sizes('scrollWidth', (el) => (el.tagName === 'UL' ? 700 : 0));
    try {
      renderInApp(<LinkTabs label="প্রকল্পের অংশ" items={TABS} />);
      const row = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' }).querySelector('ul')!;
      expect(row).toHaveAttribute('data-more', 'end');
      row.scrollLeft = 200;
      fireEvent.scroll(row);
      expect(row).toHaveAttribute('data-more', 'both');
      row.scrollLeft = 400;
      fireEvent.scroll(row);
      expect(row).toHaveAttribute('data-more', 'start');
    } finally {
      for (const [name, descriptor] of kept) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    }
  });

  it('measures again when the record gains tabs', () => {
    // a row 400 px wide, each tab 150 px: one tab fits, three do not
    const kept = new Map<string, PropertyDescriptor | undefined>();
    const sizes = (name: string, value: (el: HTMLElement) => number) => {
      kept.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get() { return value(this as HTMLElement); } });
    };
    sizes('clientWidth', (el) => (el.tagName === 'UL' ? 400 : 0));
    sizes('scrollWidth', (el) => (el.tagName === 'UL' ? el.children.length * 150 : 0));
    function GrowingTabs() {
      const [all, setAll] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setAll(true)}>
            more
          </button>
          <LinkTabs label="প্রকল্পের অংশ" items={all ? TABS : TABS.slice(0, 1)} />
        </>
      );
    }
    try {
      renderInApp(<GrowingTabs />);
      const row = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' }).querySelector('ul')!;
      expect(row).not.toHaveAttribute('data-more');
      fireEvent.click(screen.getByRole('button', { name: 'more' }));
      expect(row).toHaveAttribute('data-more', 'end');
    } finally {
      for (const [name, descriptor] of kept) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    }
  });

  it('marks no side where every tab is in view', () => {
    renderInApp(<LinkTabs label="প্রকল্পের অংশ" items={TABS} />);
    const row = screen.getByRole('navigation', { name: 'প্রকল্পের অংশ' }).querySelector('ul')!;
    expect(row).not.toHaveAttribute('data-more');
  });

  it('opens a tab’s page by the keyboard', async () => {
    const user = userEvent.setup();
    renderInApp(<LinkTabs label="প্রকল্পের অংশ" items={TABS} />);
    await user.tab();
    expect(screen.getByRole('link', { name: 'সারসংক্ষেপ' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'আবেদন' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Applications page' })).toBeInTheDocument();
  });
});
