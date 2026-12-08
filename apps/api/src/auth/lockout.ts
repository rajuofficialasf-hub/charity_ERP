import type { Logger } from 'pino';
import { answerOrBusy } from '../core/answer-or-busy.js';
import type { PrismaService } from '../core/prisma.service.js';

/**
 * Lockout rule (docs/architecture/AUTH.md, "Lockout after failed attempts"): 5 consecutive failures
 * lock the login id for 15 minutes, and the count starts again when 15 minutes pass with no failure.
 */
export const LOCKOUT_RULES = {
  maxFailures: 5,
  lockMs: 15 * 60_000,
  windowMs: 15 * 60_000,
} as const;

/** The failures counted so far, or none once the window has passed since the last one. */
export function liveFailures(failedCount: number, lastFailedAt: Date | null, now: Date): number {
  if (!lastFailedAt || now.getTime() - lastFailedAt.getTime() >= LOCKOUT_RULES.windowMs) return 0;
  return failedCount;
}

/** Next counter state after a failed attempt: either a higher count or a lock until a time. */
export function afterFailure(
  failedCount: number,
  lastFailedAt: Date | null,
  now: Date,
): { failedCount: number; lockedUntil: Date | null } {
  const next = liveFailures(failedCount, lastFailedAt, now) + 1;
  if (next >= LOCKOUT_RULES.maxFailures)
    return { failedCount: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_RULES.lockMs) };
  return { failedCount: next, lockedUntil: null };
}

/** Whole minutes until a lock ends, at least 1 (shown on the login screen, docs/ui/SCREENS.md "Login and password reset"). */
export function minutesLeft(lockedUntil: Date, now: Date): number {
  return Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 60_000));
}

/**
 * The same lockout for login ids without an account, so that a lock never tells an attacker whether
 * an account exists. Keyed by the keyed hash of the normalized login id.
 */
export interface UnknownIdLockout {
  /** The end of the id's lock, or null when it is not locked at `now`. */
  lockedUntil(key: string, now: Date): Promise<Date | null>;
  /** Counts a failure as `afterFailure` does; the end of the lock it set, or null. */
  fail(key: string, now: Date): Promise<Date | null>;
}

/**
 * The lockout of unknown login ids in the table `login_unknown_locks`, shared by every API process,
 * so an unknown id locks after the same failures as an account's row (docs/architecture/AUTH.md,
 * "Lockout after failed attempts"). The times are the app's clock, as for an account. A database
 * that does not answer fails the sign-in as busy, never as a wrong password or an open id.
 */
export class PgUnknownIdLockout implements UnknownIdLockout {
  constructor(
    private readonly prisma: Pick<PrismaService, '$queryRaw'>,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  async lockedUntil(key: string, now: Date): Promise<Date | null> {
    const [row] = await this.answer(
      () => this.prisma.$queryRaw<{ locked_until: Date }[]>`
        SELECT locked_until FROM login_unknown_locks WHERE key = ${key} AND locked_until > ${now}`,
    );
    return row?.locked_until ?? null;
  }

  /**
   * One upsert with the rule of `afterFailure`: one failure more, or a lock with the count back at
   * 0 when it reaches the limit. The row's last change is its last failure, so a count older than
   * the window starts again. A lock that a parallel failure has just set stands as it is.
   */
  async fail(key: string, now: Date): Promise<Date | null> {
    const max = LOCKOUT_RULES.maxFailures;
    const lockEnd = new Date(now.getTime() + LOCKOUT_RULES.lockMs);
    const windowStart = new Date(now.getTime() - LOCKOUT_RULES.windowMs);
    const [row] = await this.answer(
      () => this.prisma.$queryRaw<{ locked_until: Date | null }[]>`
        INSERT INTO login_unknown_locks AS l (key, failed_count, locked_until, updated_at)
        VALUES (
          ${key},
          CASE WHEN 1 >= ${max} THEN 0 ELSE 1 END,
          CASE WHEN 1 >= ${max} THEN ${lockEnd}::timestamptz END,
          ${now}
        )
        ON CONFLICT (key) DO UPDATE SET
          failed_count = CASE
            WHEN l.locked_until > ${now} THEN l.failed_count
            WHEN l.updated_at <= ${windowStart}::timestamptz THEN CASE WHEN 1 >= ${max} THEN 0 ELSE 1 END
            WHEN l.failed_count + 1 >= ${max} THEN 0
            ELSE l.failed_count + 1 END,
          locked_until = CASE
            WHEN l.locked_until > ${now} THEN l.locked_until
            WHEN l.updated_at <= ${windowStart}::timestamptz THEN CASE WHEN 1 >= ${max} THEN ${lockEnd}::timestamptz END
            WHEN l.failed_count + 1 >= ${max} THEN ${lockEnd}::timestamptz
            ELSE NULL END,
          updated_at = ${now}
        RETURNING locked_until`,
    );
    return row?.locked_until && row.locked_until > now ? row.locked_until : null;
  }

  private answer<T>(statement: () => Promise<T>): Promise<T> {
    return answerOrBusy(statement, this.logger, 'the lockout of unknown login ids did not answer');
  }
}
