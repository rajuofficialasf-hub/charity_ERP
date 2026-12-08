import type { ClientRateLimitInfo, IncrementResponse, Options, Store } from 'express-rate-limit';
import type { Logger } from 'pino';
import { answerOrBusy } from '../core/answer-or-busy.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';

interface CounterRow {
  hits: number;
  reset_at: Date;
}

/**
 * The counters of one rate limiter in the table `rate_limit_counters`, shared by every API process,
 * so a limit counts once however many processes answer (docs/api/API_STANDARDS.md, "Rate
 * limiting"). Each window is one row under the keyed hash of the limiter's key, so the table holds
 * no login id or address. The times come from the database, the one clock all processes share.
 *
 * A database that does not answer refuses the request as busy: a limit is never skipped. Each
 * limiter needs a store of its own (the library refuses one store under two limiters), which learns
 * its window's length from `init`.
 */
export class PgRateLimitStore implements Store {
  /** The keys are counted for every process, not in this one. */
  readonly localKeys = false;
  private windowMs = 60_000;

  constructor(
    private readonly prisma: Pick<PrismaService, '$queryRaw' | '$executeRaw'>,
    private readonly hashKey: (key: string) => string,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  /** One statement: a new window at 1 when the old one ended, otherwise one more hit. */
  async increment(key: string): Promise<IncrementResponse> {
    const [row] = await this.answer(
      () => this.prisma.$queryRaw<CounterRow[]>`
        INSERT INTO rate_limit_counters AS c (key, hits, reset_at)
        VALUES (${this.hashKey(key)}, 1, now() + ${this.windowMs}::float8 * interval '1 millisecond')
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE WHEN c.reset_at <= now() THEN 1 ELSE c.hits + 1 END,
          reset_at = CASE WHEN c.reset_at <= now() THEN EXCLUDED.reset_at ELSE c.reset_at END
        RETURNING hits, reset_at`,
    );
    if (!row) throw new ApiError('server.busy', 503);
    return { totalHits: row.hits, resetTime: row.reset_at };
  }

  /**
   * Gives a hit back after the request finished (a window that counts only failures). The library
   * gives nothing back once the window it counted in has ended by its clock; here only a live
   * window takes it and never below zero, so a window another process ended in between loses
   * nothing. The response has gone already, so a database that does not answer is logged and the
   * hit stays counted.
   */
  async decrement(key: string): Promise<void> {
    try {
      await this.prisma.$executeRaw`
        UPDATE rate_limit_counters SET hits = GREATEST(hits - 1, 0)
         WHERE key = ${this.hashKey(key)} AND reset_at > now()`;
    } catch (error) {
      this.logger.warn({ err: error }, 'a rate-limit hit was not given back');
    }
  }

  /** Ends the window by its time; the API deletes no row of this table, the sweep does. */
  async resetKey(key: string): Promise<void> {
    await this.answer(
      () => this.prisma.$executeRaw`
        UPDATE rate_limit_counters SET hits = 0, reset_at = now() WHERE key = ${this.hashKey(key)}`,
    );
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const [row] = await this.answer(
      () => this.prisma.$queryRaw<CounterRow[]>`
        SELECT hits, reset_at FROM rate_limit_counters
         WHERE key = ${this.hashKey(key)} AND reset_at > now()`,
    );
    return row ? { totalHits: row.hits, resetTime: row.reset_at } : undefined;
  }

  private answer<T>(statement: () => Promise<T>): Promise<T> {
    return answerOrBusy(statement, this.logger, 'the rate-limit store did not answer');
  }
}
