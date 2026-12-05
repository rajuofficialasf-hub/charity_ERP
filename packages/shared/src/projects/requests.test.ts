import { describe, expect, it } from 'vitest';
import { projectCloseSchema } from './requests.js';

// The close of a project: its reason, and the reason for a stock difference when there is one.
describe('the close request', () => {
  it('takes the reason alone, or with the reason for a stock difference', () => {
    expect(projectCloseSchema.parse({ reason: ' কাজ শেষ ' })).toEqual({ reason: 'কাজ শেষ' });
    expect(
      projectCloseSchema.parse({
        reason: 'কাজ শেষ',
        stockDifferenceReason: 'দুটি প্যাকেজ হারিয়েছে',
      }),
    ).toEqual({ reason: 'কাজ শেষ', stockDifferenceReason: 'দুটি প্যাকেজ হারিয়েছে' });
  });

  it('refuses a blank difference reason and any other field', () => {
    expect(
      projectCloseSchema.safeParse({ reason: 'কাজ শেষ', stockDifferenceReason: '  ' }).success,
    ).toBe(false);
    expect(projectCloseSchema.safeParse({ reason: 'কাজ শেষ', force: true }).success).toBe(false);
    expect(projectCloseSchema.safeParse({}).success).toBe(false);
  });
});
