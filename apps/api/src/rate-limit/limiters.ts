import type { Request, RequestHandler } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import type { Env } from '../config/env.js';
import { ApiError } from '../i18n/api-error.js';
import type { OfficeAddresses } from './office-addresses.js';
import { RATE_LIMITS, type RateLimitClass, type RateWindow } from './rate-limit.js';

/**
 * Limiter chains of the rate-limit classes, one chain per route (docs/api/API_STANDARDS.md, "Rate
 * limiting").
 */
export interface RateLimiters {
  for(cls: RateLimitClass | 'none', route: string): RequestHandler[];
}

/**
 * A request the route itself refused: a wrong password or a locked id (4xx). A request a limit
 * refused (429) is not one, or phones trying again after `Retry-After` would keep the window full;
 * nor is a server error.
 */
const refusedByRoute = (status: number) => status >= 400 && status < 500 && status !== 429;

/**
 * express-rate-limit with the counters in `storeFor`'s stores (the database's in the app, shared by
 * every API process; the library's memory when none is given): every window of a class must have
 * room; the windows counted by the address run first, and in each group the tightest runs last so
 * its `RateLimit-*` headers win; a 429 carries `Retry-After`
 * and the catalogue code. `RATE_LIMITS_RELAXED` multiplies every limit by 100 for the E2E run.
 * Keys are our own strings (login id, address, session, user, IP), so the library's IP
 * validations are off; the client address itself comes through `trust proxy`. A request from an
 * office address skips every window counted by the address; the windows of a login id, a code's
 * address, a draft, a session or a user count it as anyone's.
 */
export function createRateLimiters(
  env: Env,
  office?: Pick<OfficeAddresses, 'matches'>,
  storeFor?: () => Store,
): RateLimiters {
  const factor = env.RATE_LIMITS_RELAXED ? 100 : 1;
  const sharedLimiters = new Map<string, RequestHandler>();
  const skipOf = (window: RateWindow): ((req: Request) => boolean) | undefined => {
    const own = window.skip;
    if (!window.byIp || !office) return own;
    return (req) => office.matches(req.ip) || (own?.(req) ?? false);
  };
  // `place`, the window's place in its class, keeps two windows of one class and key apart in a
  // shared store (a login id's minute and hour; the start and the submit day of one address)
  const limiter = (
    cls: RateLimitClass,
    route: string,
    window: RateWindow,
    place: number,
  ): RequestHandler => {
    const skip = skipOf(window);
    return rateLimit({
      windowMs: window.ttlMs,
      limit: window.limit * factor,
      standardHeaders: 'draft-6',
      legacyHeaders: false,
      keyGenerator: (req) => `${cls}:${route}:${place}:${window.key(req)}`,
      ...(skip ? { skip } : {}),
      // only a request the route refused stays counted; any other answer gives its hit back once
      // sent (the store's decrement)
      ...(window.failuresOnly
        ? {
            skipSuccessfulRequests: true,
            requestWasSuccessful: (_req, res) => !refusedByRoute(res.statusCode),
          }
        : {}),
      // a store of its own for each limiter: the library refuses one store under two
      ...(storeFor ? { store: storeFor() } : {}),
      validate: {
        keyGeneratorIpFallback: false,
        trustProxy: false,
        xForwardedForHeader: false,
      },
      handler: (req, _res, next) => {
        const reset = (req as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
        const seconds = reset ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : 60;
        next(new ApiError('rate_limit.exceeded', 429, undefined, undefined, seconds));
      },
    });
  };
  return {
    for(cls, route) {
      if (cls === 'none') return [];
      // Every route has its own budget per key unless a window is shared by
      // the routes of its class. IP windows run first, so a
      // flood of made-up ids is refused by the address before it fills the per-id counters; the
      // tightest window runs last so its headers reach the client.
      const ofClass = RATE_LIMITS[cls];
      const windows = [...ofClass].sort(
        (a, b) => Number(b.byIp ?? false) - Number(a.byIp ?? false) || b.limit - a.limit,
      );
      return windows.map((window) => {
        const place = ofClass.indexOf(window);
        if (!window.shared) return limiter(cls, route, window, place);
        // one middleware (and so one counter store) for every route of the class
        const key = `${cls}:${place}`;
        let shared = sharedLimiters.get(key);
        if (!shared) {
          shared = limiter(cls, '*', window, place);
          sharedLimiters.set(key, shared);
        }
        return shared;
      });
    },
  };
}
