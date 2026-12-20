// @vitest-environment jsdom
// The form bar this app added to the asf template (listed in local.json): the actions of a form,
// kept at the bottom of a phone's screen, with what is wrong said beside the field and the first
// wrong field taking focus, and the stepper naming the part a long form is at.
import '@testing-library/jest-dom/vitest';

import { z } from 'zod';
import { useForm } from 'react-hook-form';
import userEvent from '@testing-library/user-event';
import { zodResolver } from '@hookform/resolvers/zod';
import { it, expect, describe, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';

import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';
import { Form, Button, FormBar, Stepper, UiProvider, FormTextField, FormSubmitButton } from './index';

afterEach(() => {
  cleanup();
  resetPage();
});

const schema = z.object({
  name: z.string().min(1, 'নাম লিখুন'),
  village: z.string().min(1, 'গ্রামের নাম লিখুন'),
});
type Values = z.infer<typeof schema>;

function Receipt({ message, onSave = () => {} }: { message?: string; onSave?: (values: Values) => void }) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '', village: '' } });
  return (
    <UiProvider>
      <Form form={form} onSubmit={onSave} label="গ্রহণের তথ্য">
        <FormTextField name="name" label="নাম" required />
        <FormTextField name="village" label="গ্রাম" required />
        <FormBar label="ফর্মের কাজ" message={message} note="2টি ঘর বাকি">
          <FormSubmitButton>সংরক্ষণ করুন</FormSubmitButton>
          <Button variant="text" onClick={() => {}}>
            বাতিল
          </Button>
        </FormBar>
      </Form>
    </UiProvider>
  );
}

describe('the form bar', () => {
  it('stays at the bottom of a phone, above the tabs of the shell, with its actions inside', async () => {
    stubWidth(true);
    const { container } = render(<Receipt />);
    const bar = screen.getByRole('group', { name: 'ফর্মের কাজ' });
    expect(bar).toHaveAttribute('data-stuck', 'true');
    expect(bar).toHaveStyle({ position: 'sticky' });
    // the shell says how high its tabs are; without a shell the bar sits on the screen's edge
    expect(getComputedStyle(bar).bottom).toBe('var(--asf-bar-bottom, 0px)');
    expect(within(bar).getByRole('button', { name: 'সংরক্ষণ করুন' })).toHaveAttribute('type', 'submit');
    expect(within(bar).getByRole('button', { name: 'বাতিল' })).toBeInTheDocument();
    expect(within(bar).getByText('2টি ঘর বাকি')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('sits where it is written on a wider screen, and sticks there too when asked', () => {
    stubWidth(false);
    render(<Receipt />);
    const bar = screen.getByRole('group', { name: 'ফর্মের কাজ' });
    expect(bar).not.toHaveAttribute('data-stuck');
    expect(bar).not.toHaveStyle({ position: 'sticky' });
    cleanup();
    render(
      <UiProvider>
        <FormBar label="দিনের কাজ" stick="always">
          <Button onClick={() => {}}>সংরক্ষণ করুন</Button>
        </FormBar>
      </UiProvider>,
    );
    expect(screen.getByRole('group', { name: 'দিনের কাজ' })).toHaveStyle({ position: 'sticky' });
  });

  it('says what stops the form as an alert above its actions', () => {
    stubWidth(true);
    render(<Receipt message="2টি ঘরে ভুল আছে" />);
    const bar = screen.getByRole('group', { name: 'ফর্মের কাজ' });
    expect(within(bar).getByRole('alert')).toHaveTextContent('2টি ঘরে ভুল আছে');
  });
});

describe('a form that is sent with something wrong', () => {
  it('says it under the field, ties the words to the field and moves to the first wrong one', async () => {
    stubWidth(true);
    const user = userEvent.setup();
    const onSave = () => {
      throw new Error('a form with errors is not sent');
    };
    render(<Receipt onSave={onSave} />);
    await user.click(screen.getByRole('button', { name: 'সংরক্ষণ করুন' }));
    const name = await screen.findByRole('textbox', { name: /নাম/ });
    const village = screen.getByRole('textbox', { name: /গ্রাম/ });
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('নাম লিখুন');
    expect(village).toHaveAccessibleDescription('গ্রামের নাম লিখুন');
    expect(name).toHaveFocus();
  });
});

describe('the parts of a long form', () => {
  it('names the part the form is at', () => {
    stubWidth(true);
    render(
      <UiProvider>
        <Stepper label="আবেদনের অংশ" steps={['পরিচয়', 'ঠিকানা', 'পরিবার']} current={1} />
      </UiProvider>,
    );
    const parts = within(screen.getByRole('list', { name: 'আবেদনের অংশ' })).getAllByRole('listitem');
    expect(parts).toHaveLength(3);
    expect(parts[1]).toHaveAttribute('aria-current', 'step');
    expect(parts[1]).toHaveTextContent('ঠিকানা');
    expect(parts[0]).not.toHaveAttribute('aria-current');
  });
});
