import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENDED_LOCK_KEEP_MS, UNKNOWN_COUNT_KEEP_DAYS } from '../../src/jobs/rate-limit-sweep.js';
import { type AuthHarness, authHarness } from './support/auth-app.js';

// The sweep removes the rate-limit windows that ended and the locks of unknown login ids a while
// after they ended, so the two tables hold only the live ones; a count that never reached a lock
// goes 30 days after its last failure.
let h: AuthHarness;
const DAY_MS = 24 * 60 * 60_000;

beforeAll(async () => {
  h = await authHarness();
});
afterAll(async () => h.close());

const keysOf = async (table: 'rate_limit_counters' | 'login_unknown_locks') =>
  (await h.db.query<{ key: string }>(`SELECT key FROM ${table} ORDER BY key`)).rows.map(
    (r) => r.key,
  );

describe('the sweep of the rate-limit counters and the unknown-id locks', () => {
  it('removes ended windows, locks ended a while ago and idle counts, and keeps the rest', async () => {
    await h.db.query(`DELETE FROM rate_limit_counters`);
    await h.db.query(`DELETE FROM login_unknown_locks`);
    const now = h.clock.now();
    const at = (ms: number) => new Date(now.getTime() + ms);
    await h.db.query(
      `INSERT INTO rate_limit_counters (key, hits, reset_at) VALUES
         ('window-ended', 9, now() - interval '1 second'),
         ('window-live', 3, now() + interval '1 minute')`,
    );
    await h.db.query(
      `INSERT INTO login_unknown_locks (key, failed_count, locked_until, updated_at) VALUES
         ('lock-ended', 0, $1, $2),
         ('lock-just-ended', 0, $3, $4),
         ('lock-live', 0, $5, $6),
         ('count-idle', 2, NULL, $7),
         ('count-recent', 2, NULL, $8)`,
      [
        at(-ENDED_LOCK_KEEP_MS - 1000),
        at(-ENDED_LOCK_KEEP_MS - 16 * 60_000),
        at(-1000),
        at(-16 * 60_000),
        at(10 * 60_000),
        at(-5 * 60_000),
        at(-UNKNOWN_COUNT_KEEP_DAYS * DAY_MS - 1000),
        at(-(UNKNOWN_COUNT_KEEP_DAYS - 1) * DAY_MS),
      ],
    );

    await expect(h.container.rateLimitSweep.run()).resolves.toEqual({ counters: 1, locks: 2 });
    expect(await keysOf('rate_limit_counters')).toEqual(['window-live']);
    // a lock that just ended stays a sweep's interval, for a host whose clock runs behind
    expect(await keysOf('login_unknown_locks')).toEqual([
      'count-recent',
      'lock-just-ended',
      'lock-live',
    ]);
    // a second run finds nothing
    await expect(h.container.rateLimitSweep.run()).resolves.toEqual({ counters: 0, locks: 0 });
  });

  it('removes a backlog in batches until none is left', async () => {
    await h.db.query(`DELETE FROM rate_limit_counters`);
    await h.db.query(
      `INSERT INTO rate_limit_counters (key, hits, reset_at)
       SELECT 'old-' || n, 1, now() - interval '1 hour' FROM generate_series(1, 25) AS n`,
    );
    await expect(h.container.rateLimitSweep.run(10)).resolves.toEqual({ counters: 25, locks: 0 });
    expect(await keysOf('rate_limit_counters')).toEqual([]);
  });
});
