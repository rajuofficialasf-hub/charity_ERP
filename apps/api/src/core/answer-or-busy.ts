import type { Logger } from 'pino';
import { ApiError } from '../i18n/api-error.js';

/**
 * Runs a statement of a store the request cannot go on without (the rate-limit counters, the
 * lockout of unknown login ids). A database that does not answer refuses the request as busy, with
 * the cause in the log and never in the response, so a check is never skipped.
 */
export async function answerOrBusy<T>(
  statement: () => Promise<T>,
  logger: Pick<Logger, 'warn'>,
  what: string,
): Promise<T> {
  try {
    return await statement();
  } catch (error) {
    logger.warn({ err: error }, what);
    throw new ApiError('server.busy', 503);
  }
}
