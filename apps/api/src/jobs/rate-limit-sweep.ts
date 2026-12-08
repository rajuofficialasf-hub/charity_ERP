import type { Logger } from 'pino';
import type { Clock } from '../core/clock.js';
import type { PrismaService } from '../core/prisma.service.js';

/** Every 15 minutes on the maintenance queue of the background jobs. */
export const RATE_LIMIT_SWEEP_CRON = '*/15 * * * *';

/** How long a count of failures that never reached a lock is kept after its last failure. */
export const UNKNOWN_COUNT_KEEP_DAYS = 30;
/**
 * How long an ended lock stays before the sweep takes it: one sweep's interval, so a host whose
 * clock runs a little behind still finds the lock it wrote.
 */
export const ENDED_LOCK_KEEP_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Removes the rate-limit windows that ended, the locks of unknown login ids 15 minutes after they
 * ended, and a count of failures that never reached a lock 30 days after its last failure, so the
 * two tables hold the live rows only (docs/database/DATABASE_SCHEMA.md, "rate_limit_counters" and
 * "login_unknown_locks"). A window ends by the database's clock, as the store counts it; a lock by
 * the app's clock, as it was written. Each statement removes one batch, so a backlog never holds a
 * long lock on a table the sign-in writes to, and checks its condition again on each row it
 * removes, so a row a request renewed in between stays. Idempotent: a second run finds nothing.
 */
export class RateLimitSweep {
  constructor(
    private readonly prisma: Pick<PrismaService, '$executeRaw'>,
    private readonly clock: Clock,
    private readonly logger: Pick<Logger, 'info'>,
  ) {}

  async run(batch = 5_000, maxBatches = 100): Promise<{ counters: number; locks: number }> {
    const now = this.clock.now();
    const idleBefore = new Date(now.getTime() - UNKNOWN_COUNT_KEEP_DAYS * DAY_MS);
    const lockEndedBefore = new Date(now.getTime() - ENDED_LOCK_KEEP_MS);
    const counters = await this.inBatches(
      batch,
      maxBatches,
      () => this.prisma.$executeRaw`
      DELETE FROM rate_limit_counters
       WHERE key IN (SELECT key FROM rate_limit_counters WHERE reset_at <= now() LIMIT ${batch})
         AND reset_at <= now()`,
    );
    const locks = await this.inBatches(
      batch,
      maxBatches,
      () => this.prisma.$executeRaw`
      DELETE FROM login_unknown_locks
       WHERE key IN (
               SELECT key FROM login_unknown_locks
                WHERE locked_until <= ${lockEndedBefore}
                   OR (locked_until IS NULL AND updated_at < ${idleBefore})
                LIMIT ${batch})
         AND (locked_until <= ${lockEndedBefore}
              OR (locked_until IS NULL AND updated_at < ${idleBefore}))`,
    );
    this.logger.info({ counters, locks }, 'ended rate-limit windows and locks swept');
    return { counters, locks };
  }

  private async inBatches(
    batch: number,
    maxBatches: number,
    remove: () => Promise<number>,
  ): Promise<number> {
    let removed = 0;
    for (let i = 0; i < maxBatches; i += 1) {
      const count = await remove();
      removed += count;
      if (count < batch) break;
    }
    return removed;
  }
}
