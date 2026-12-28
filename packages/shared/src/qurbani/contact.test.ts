import { describe, expect, it } from 'vitest';
import { readEmail, readMobile } from './contact.js';

describe('a donor mobile', () => {
  it.each([
    ['01712345678', '01712345678'],
    ['1712345678', '01712345678'],
    ['8801712345678', '01712345678'],
    ['+8801712345678', '01712345678'],
    ['008801712345678', '01712345678'],
    ['+880 1712-345678', '01712345678'],
    ['০১৭১২৩৪৫৬৭৮', '01712345678'],
  ])('stores the Bangladeshi number %s as %s', (cell, stored) => {
    expect(readMobile(cell)).toEqual({ value: stored, unreadable: false });
  });

  it('stores a number with another country code with a leading plus', () => {
    expect(readMobile('491701234567')).toEqual({ value: '+491701234567', unreadable: false });
    expect(readMobile('+44 7911 123456')).toEqual({ value: '+447911123456', unreadable: false });
    expect(readMobile('0044 791112345')).toEqual({ value: '+44791112345', unreadable: false });
  });

  it('keeps anything else as written and marks it unreadable', () => {
    expect(readMobile('abc')).toEqual({ value: 'abc', unreadable: true });
    expect(readMobile('0171234567')).toEqual({ value: '0171234567', unreadable: true });
    expect(readMobile('12345')).toEqual({ value: '12345', unreadable: true });
    expect(readMobile('17123456789')).toEqual({ value: '17123456789', unreadable: true });
  });

  it('reads an empty cell as no number', () => {
    expect(readMobile('  ')).toEqual({ value: null, unreadable: false });
    expect(readMobile(null)).toEqual({ value: null, unreadable: false });
  });
});

describe('a donor email', () => {
  it('takes one valid address in lower case', () => {
    expect(readEmail(' Donor@Example.org ')).toEqual({
      value: 'donor@example.org',
      unreadable: false,
    });
  });

  it.each([
    'a@x.org, b@y.org',
    'a@x.org; b@y.org',
    'Name <a@x.org>',
    'a@x',
    'no address',
    'a@@x.org',
  ])('keeps %s as written, unreadable, so no mail goes to it', (cell) => {
    expect(readEmail(cell)).toEqual({ value: cell, unreadable: true });
  });

  it('reads an empty cell as no address', () => {
    expect(readEmail('')).toEqual({ value: null, unreadable: false });
  });
});
