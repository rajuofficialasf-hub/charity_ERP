import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ME, refreshAs, renderApp } from '../../test/auth';
import { ProfileFigures, ProfileGlance, ProfileNow } from './ProfileGlance';

// The pieces a person's profile is laid out with: the figures under the head and what to know now.
beforeEach(() => refreshAs(ME));

describe('ProfileFigures', () => {
  it('names each figure and leaves out the ones the profile does not hold', () => {
    renderApp(
      <ProfileFigures
        items={[
          { id: 'help', label: 'সহায়তা', value: '3 বার' },
          { id: 'applications', label: 'আবেদন', value: undefined },
          { id: 'family', label: 'পরিবার', value: '5 জন' },
        ]}
      />,
    );
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    expect(terms).toEqual(['সহায়তা', 'পরিবার']);
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(values).toEqual(['3 বার', '5 জন']);
  });

  it('draws nothing when the profile holds no figure', () => {
    const { container } = renderApp(
      <ProfileFigures
        items={[
          { id: 'help', label: 'সহায়তা', value: null },
          { id: 'family', label: 'পরিবার', value: '' },
        ]}
      />,
    );
    expect(container.querySelector('dl')).toBeNull();
  });
});

describe('ProfileNow', () => {
  it('lists the marks with their words and takes the reader where a mark points', async () => {
    const open = vi.fn();
    renderApp(
      <ProfileNow
        title="এখন যা জানা দরকার"
        none="বিশেষ কিছু নেই"
        marks={[
          {
            id: 'blocked',
            tone: 'error',
            icon: 'block',
            text: 'ব্লকলিস্টে আছেন',
            detail: 'কারণ: নমুনা কারণ',
          },
          {
            id: 'corrections',
            tone: 'warning',
            icon: 'file',
            text: '1টি সংশোধনের অনুরোধ অপেক্ষায়',
            action: { label: 'দেখুন', onClick: open },
          },
        ]}
      />,
    );
    expect(screen.getByRole('heading', { name: 'এখন যা জানা দরকার' })).toBeInTheDocument();
    const marks = screen.getAllByRole('listitem');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toHaveTextContent('ব্লকলিস্টে আছেন');
    expect(marks[0]).toHaveTextContent('কারণ: নমুনা কারণ');
    await userEvent.click(within(marks[1]!).getByRole('button', { name: 'দেখুন' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('draws a mark that leads to another page as a link to it', () => {
    renderApp(
      <ProfileNow
        title="এখন যা জানা দরকার"
        none="বিশেষ কিছু নেই"
        marks={[
          {
            id: 'merged',
            tone: 'info',
            icon: 'merge',
            text: 'অন্য প্রোফাইলে মার্জ হয়েছে',
            action: { label: 'খুলুন', to: '/admin/beneficiaries/7' },
          },
        ]}
      />,
    );
    const mark = screen.getByRole('listitem');
    expect(within(mark).getByRole('link', { name: 'খুলুন' })).toHaveAttribute(
      'href',
      '/admin/beneficiaries/7',
    );
    expect(within(mark).queryByRole('button')).toBeNull();
  });

  it('says so quietly when nothing needs the reader', () => {
    renderApp(<ProfileNow title="এখন যা জানা দরকার" none="বিশেষ কিছু নেই" marks={[]} />);
    expect(screen.getByText('বিশেষ কিছু নেই')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
    // one row with the title as its first line, not a card with a heading
    expect(screen.getByText('এখন যা জানা দরকার')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('ProfileGlance', () => {
  it('keeps the person before the page', () => {
    renderApp(
      <ProfileGlance person={<h1>নমুনা মানুষ</h1>}>
        <p>পাতার অংশ</p>
      </ProfileGlance>,
    );
    const person = screen.getByRole('heading', { name: 'নমুনা মানুষ' });
    const page = screen.getByText('পাতার অংশ');
    expect(person.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
