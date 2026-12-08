import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain JavaScript module of the k6 scenarios, which carry no types
import { hostOf, targetOf } from '../../../tests/load/lib/target.js';

describe('the load run target', () => {
  it('reads the host of an http(s) address with or without a port and a path', () => {
    expect(hostOf('http://127.0.0.1:4200')).toBe('127.0.0.1');
    expect(hostOf('https://Staging.Example.org/api')).toBe('staging.example.org');
    expect(hostOf('http://[::1]:4200/')).toBe('[::1]');
    expect(hostOf('ftp://127.0.0.1')).toBeNull();
  });

  it('goes to this machine without being asked', () => {
    expect(targetOf({})).toBe('http://127.0.0.1:4200');
    expect(targetOf({ BASE_URL: 'http://localhost:4200/' })).toBe('http://localhost:4200');
    expect(targetOf({ BASE_URL: 'http://[::1]:4200' })).toBe('http://[::1]:4200');
  });

  it('refuses another host unless LOAD_ALLOW_HOST names it exactly', () => {
    expect(() => targetOf({ BASE_URL: 'https://staging.example.org' })).toThrow(/not this machine/);
    expect(() =>
      targetOf({ BASE_URL: 'https://staging.example.org', LOAD_ALLOW_HOST: 'example.org' }),
    ).toThrow(/not this machine/);
    expect(
      targetOf({ BASE_URL: 'https://staging.example.org', LOAD_ALLOW_HOST: 'Staging.Example.org' }),
    ).toBe('https://staging.example.org');
  });

  it('refuses an address whose text names this machine but whose request would go elsewhere', () => {
    for (const BASE_URL of [
      'http://127.0.0.1:4200@evil.example',
      'http://localhost:x@evil.example',
      'http://127.0.0.1@evil.example',
      'http://[::1]@evil.example',
      'http://127.0.0.1\\@evil.example',
      'http://127.0.0.1 .evil.example',
    ])
      expect(() => targetOf({ BASE_URL }), BASE_URL).toThrow(/not a plain http/);
  });
});
