import { describe, expect, it } from 'vitest';
import { rowIssueText } from './row-issues';

// The words a row shows for a problem its schema found: never the schema's own English.
describe('the words of a row problem', () => {
  const words = {
    has: (key: string) => key === 'validation.required',
    text: (key: string) => `[${key}]`,
    photoLimit: 'এক সারিতে সর্বোচ্চ 10টি ছবি।',
    invalid: 'এই সারির তথ্য ঠিক নেই। আবার দেখে নিন।',
  };

  it('reads a rule’s own message key in the reader’s words', () => {
    expect(
      rowIssueText({ path: ['reason'], code: 'custom', message: 'validation.required' }, words),
    ).toBe('[validation.required]');
  });

  it('names the photo limit for too many photos', () => {
    expect(
      rowIssueText(
        {
          path: ['photoCount'],
          code: 'too_big',
          message: 'Too big: expected number to be <=10',
        },
        words,
      ),
    ).toBe('এক সারিতে সর্বোচ্চ 10টি ছবি।');
  });

  it('says the general row message for any other bare schema message', () => {
    expect(
      rowIssueText({ path: ['on'], code: 'invalid_format', message: 'Invalid ISO date' }, words),
    ).toBe('এই সারির তথ্য ঠিক নেই। আবার দেখে নিন।');
  });
});
