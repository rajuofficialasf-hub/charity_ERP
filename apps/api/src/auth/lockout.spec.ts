import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../i18n/api-error.js';
import { PgUnknownIdLockout } from './lockout.js';

const now = new Date('2026-12-08T06:00:00Z');
const cause = 'connection terminated: host db.internal:5432';

describe('the lockout of unknown login ids in the database', () => {
  it('refuses the sign-in as busy when the database does not answer, with the cause only in the log', async () => {
    const warn = vi.fn();
    const db = {
      $queryRaw: async () => {
        throw new Error(cause);
      },
    };
    const lock = new PgUnknownIdLockout(db as never, { warn });
    for (const attempt of [lock.lockedUntil('k', now), lock.fail('k', now)]) {
      const error = await attempt.then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'server.busy', status: 503 });
      expect(JSON.stringify(error) + String((error as Error).message)).not.toContain('db.internal');
    }
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]![0].err.message)).toContain('db.internal');
  });

  it('answers no lock for an id whose lock has ended, and the lock it set otherwise', async () => {
    const until = new Date(now.getTime() + 900_000);
    const rows: unknown[][] = [[], [{ locked_until: until }], [{ locked_until: null }]];
    const db = { $queryRaw: async () => rows.shift() };
    const lock = new PgUnknownIdLockout(db as never, { warn: vi.fn() });
    await expect(lock.lockedUntil('k', now)).resolves.toBeNull();
    await expect(lock.fail('k', now)).resolves.toEqual(until);
    await expect(lock.fail('k', now)).resolves.toBeNull();
  });
});
