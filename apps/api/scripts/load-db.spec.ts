import { describe, expect, it } from 'vitest';
import { checkLoadDbAccess, checkLoadPassword, LOAD_DATABASE } from './load-db.js';

const url = (db: string, host = '127.0.0.1') => `postgresql://css:pw@${host}:5433/${db}`;

describe('checkLoadDbAccess', () => {
  it('takes the load database on the server of DATABASE_URL, whatever database that names', () => {
    expect(
      checkLoadDbAccess({ NODE_ENV: 'development', DATABASE_URL: url('css_erp_dev') }),
    ).toEqual({ allowed: true, url: url(LOAD_DATABASE), database: 'css_erp_perf_load' });
  });

  it('takes LOAD_DATABASE_URL when it names the load database', () => {
    const target = checkLoadDbAccess({
      NODE_ENV: 'test',
      DATABASE_URL: url('css_erp_dev'),
      LOAD_DATABASE_URL: url(LOAD_DATABASE, 'localhost'),
    });
    expect(target).toEqual({
      allowed: true,
      url: url(LOAD_DATABASE, 'localhost'),
      database: LOAD_DATABASE,
    });
  });

  it.each(['css_erp_dev', 'css_erp_test', 'css_erp_test_e2e', 'css_erp_perf', 'css_erp_perf_x'])(
    'refuses LOAD_DATABASE_URL naming %s',
    (db) => {
      const target = checkLoadDbAccess({ NODE_ENV: 'development', LOAD_DATABASE_URL: url(db) });
      expect(target.allowed).toBe(false);
    },
  );

  it('refuses a server that is not this machine', () => {
    const target = checkLoadDbAccess({
      NODE_ENV: 'development',
      DATABASE_URL: url('css_erp_dev', 'db.example.org'),
    });
    expect(target).toEqual({ allowed: false, reason: 'host "db.example.org" is not this machine' });
  });

  it('refuses under NODE_ENV=production', () => {
    const target = checkLoadDbAccess({ NODE_ENV: 'production', DATABASE_URL: url('css_erp_dev') });
    expect(target).toEqual({ allowed: false, reason: 'NODE_ENV is production' });
  });

  it('refuses when no database address is set', () => {
    expect(checkLoadDbAccess({ NODE_ENV: 'development' }).allowed).toBe(false);
  });
});

describe('checkLoadPassword', () => {
  it('asks for the password when it is not set', () => {
    expect(checkLoadPassword(undefined)).toBe('LOAD_PASSWORD is not set');
    expect(checkLoadPassword('')).toBe('LOAD_PASSWORD is not set');
  });

  it('refuses a password shorter than 16 characters', () => {
    expect(checkLoadPassword('a'.repeat(15))).toBe(
      'LOAD_PASSWORD must have at least 16 characters',
    );
  });

  it('accepts a password of 16 characters or more', () => {
    expect(checkLoadPassword('a'.repeat(16))).toBeNull();
    expect(checkLoadPassword('a'.repeat(64))).toBeNull();
  });
});
