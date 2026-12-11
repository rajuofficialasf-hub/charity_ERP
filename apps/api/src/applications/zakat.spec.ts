import type { FormDefinition } from '@css/shared/forms';
import { describe, expect, it } from 'vitest';
import { nisabQuestions, zakatView, type ZakatRow } from './zakat.js';

const calc = (fieldKey: string, expr: unknown) => ({ fieldKey, calculation: { expr } });

describe('the questions measured against the nisab', () => {
  it('takes the question that reads the nisab and every question that reads such a question', () => {
    const definition = {
      sections: [
        {
          fields: [
            { fieldKey: 'zakat_total_assets' },
            calc('zakat_net_assets', { op: 'sub', args: [{ field: 'zakat_total_assets' }, 0] }),
            calc('zakat_status_suggestion', {
              op: 'lt',
              args: [{ field: 'zakat_net_assets' }, { setting: 'nisab_value' }],
            }),
          ],
        },
        // a later part that repeats the proposal in words, and one that reads only the totals
        {
          fields: [
            calc('zakat_note', {
              op: 'if',
              args: [{ field: 'zakat_status_suggestion' }, 'a', 'b'],
            }),
          ],
        },
        {
          fields: [
            calc('zakat_debt_share', { op: 'div', args: [{ field: 'zakat_net_assets' }, 2] }),
          ],
        },
      ],
    } as unknown as FormDefinition;
    expect([...nisabQuestions(definition)].sort()).toEqual([
      'zakat_note',
      'zakat_status_suggestion',
    ]);
  });
});

describe('the zakat assessment the office reads', () => {
  const undecided: ZakatRow = {
    nisabVersion: null,
    zakatDecision: null,
    zakatDecidedByRef: null,
    zakatDecidedAt: null,
    zakatComment: null,
  };
  const answer = (fieldKey: string, v: unknown) => ({ fieldKey, value: { t: 'calculation', v } });

  it('is absent, and reads no nisab, for an application without totals or a decision', async () => {
    let asked = 0;
    const view = await zakatView(undecided, [], () => {
      asked += 1;
      return Promise.resolve(null);
    });
    expect(view).toBeNull();
    expect(asked).toBe(0);
  });

  it('leaves out a total whose stored answer is not an amount', async () => {
    const view = await zakatView(
      undecided,
      [answer('zakat_total_assets', 'lots'), answer('zakat_net_assets', '1200.5')] as never,
      () => Promise.resolve({ versionId: 'v', value: '1000.00', effectiveFrom: '2026-01-01' }),
    );
    expect(view).toMatchObject({
      totalAssets: null,
      netAssets: '1200.50',
      proposal: 'not_eligible',
    });
  });
});
