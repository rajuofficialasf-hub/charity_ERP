import { bn } from '@css/shared/i18n/bn';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import { useWorkflowName } from './workflows-api';

const inBengali = ({ children }: { children: ReactNode }) => (
  <IntlProvider locale="bn" messages={bn}>
    {children}
  </IntlProvider>
);

describe('the name of a workflow', () => {
  it("uses the app's own text of a shipped workflow, then the template's name, then the key", () => {
    const { result } = renderHook(() => useWorkflowName('workflow_option'), {
      wrapper: inBengali,
    });
    const name = result.current;
    expect(name('distribution', { bn: 'অন্য নাম', en: 'Other' })).toBe('বিতরণ (শীতবস্ত্র, ইফতার)');
    expect(name('meat_share', { bn: 'মাংস ভাগ', en: 'Meat share' })).toBe('মাংস ভাগ');
    expect(name('meat_share')).toBe('meat_share');
  });
});
