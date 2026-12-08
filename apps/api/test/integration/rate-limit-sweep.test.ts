import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AuthHarness, authHarness } from './support/auth-app.js';

// The sweep removes the rate-limit windows and the locks of unknown login ids that ended, so the
// two tables hold only the live ones; a count that never reached a lock goes 30 days after its
// last failure.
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
  it('removes ended windows, ended locks and counts idle for 30 days, and keeps the live ones', async () => {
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
         ('lock-live', 0, $3, $4),
         ('count-idle-30-days', 2, NULL, $5),
         ('count-idle-29-days', 2, NULL, $6)`,
      [
        at(-1000),
        at(-16 * 60_000),
        at(10 * 60_000),
        at(-5 * 60_000),
        at(-30 * DAY_MS - 1000),
        at(-29 * DAY_MS),
      ],
    );

    await expect(h.container.rateLimitSweep.run()).resolves.toEqual({ counters: 1, locks: 2 });
    expect(await keysOf('rate_limit_counters')).toEqual(['window-live']);
    expect(await keysOf('login_unknown_locks')).toEqual(['count-idle-29-days', 'lock-live']);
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
