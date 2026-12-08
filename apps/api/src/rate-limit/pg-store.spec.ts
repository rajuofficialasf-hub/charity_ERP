import type { Options } from 'express-rate-limit';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../i18n/api-error.js';
import { PgRateLimitStore } from './pg-store.js';

interface Call {
  sql: string;
  values: unknown[];
}

/** A database stand-in that records each tagged statement and answers with the given rows. */
function fakeDb(answer: (call: Call) => unknown) {
  const calls: Call[] = [];
  const run = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const call = { sql: strings.join('?'), values };
    calls.push(call);
    return answer(call);
  };
  return { db: { $queryRaw: run, $executeRaw: run }, calls };
}

const hash = (key: string) => `hashed(${key})`;
const logger = { warn: vi.fn() };

function storeOver(answer: (call: Call) => unknown, windowMs = 60_000) {
  const { db, calls } = fakeDb(answer);
  const store = new PgRateLimitStore(db as never, hash, logger);
  store.init({ windowMs } as Options);
  return { store, calls };
}

describe('the rate-limit store in the database', () => {
  it('counts in the shared table and answers the hits and the end of the window from the row', async () => {
    const resetAt = new Date('2026-12-08T06:01:00Z');
    const { store, calls } = storeOver(() => [{ hits: 3, reset_at: resetAt }], 3_600_000);
    await expect(store.increment('login:/auth/login:id:mobile:01711000000')).resolves.toEqual({
      totalHits: 3,
      resetTime: resetAt,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toContain('INSERT INTO rate_limit_counters');
    expect(calls[0]!.values).toContain(3_600_000);
    expect(store.localKeys).toBe(false);
  });

  it('writes the keyed hash of the key, never the key itself', async () => {
    const { store, calls } = storeOver(() => [{ hits: 1, reset_at: new Date() }]);
    await store.increment('login:/auth/login:ip:203.0.113.7');
    await store.get('login:/auth/login:ip:203.0.113.7');
    const values = calls.flatMap((c) => c.values).map(String);
    expect(values).toContain('hashed(login:/auth/login:ip:203.0.113.7)');
    expect(values.some((v) => v === 'login:/auth/login:ip:203.0.113.7')).toBe(false);
  });

  it('refuses the request as busy when the database does not answer, and never lets it through', async () => {
    const { store } = storeOver(() => {
      throw new Error('connection terminated: host db:5432');
    });
    const refusal = store.increment('default:/me:user:1');
    await expect(refusal).rejects.toBeInstanceOf(ApiError);
    await expect(refusal).rejects.toMatchObject({ code: 'server.busy', status: 503 });
    const error = await refusal.catch((e: unknown) => e);
    expect(JSON.stringify(error) + String((error as Error).message)).not.toContain('db:5432');
    await expect(store.get('default:/me:user:1')).rejects.toMatchObject({ code: 'server.busy' });
  });

  it('gives a hit back only inside a live window, never below zero, and never fails the finished request', async () => {
    const { store, calls } = storeOver(() => 1);
    await store.decrement('login:/auth/login:ip:203.0.113.7');
    expect(calls[0]!.sql).toContain('GREATEST(hits - 1, 0)');
    expect(calls[0]!.sql).toContain('reset_at > now()');

    const failing = storeOver(() => {
      throw new Error('connection terminated');
    });
    await expect(failing.store.decrement('login:/auth/login:ip:1')).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('answers no window for a key whose window has ended', async () => {
    const { store } = storeOver(() => []);
    await expect(store.get('default:/me:user:1')).resolves.toBeUndefined();
  });
});
