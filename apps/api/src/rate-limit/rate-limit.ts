import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { normalizeLoginId } from '../auth/login-id.js';
import { PROBLEM_REPORT_LIMITS } from '@css/shared/problem-reports';
import { currentContext } from '../core/request-context.js';

/**
 * The rate-limit classes (docs/api/API_STANDARDS.md, "Rate limiting"), the same values as OpenAPI
 * `x-rate-limit`.
 */
export type RateLimitClass =
  | 'login'
  | 'otp-request'
  | 'otp-verify'
  | 'password-reset'
  | 'refresh'
  | 'public-form'
  | 'reference-read'
  | 'registration'
  | 'default'
  | 'list'
  | 'sync'
  | 'upload'
  | 'lookup'
  | 'export'
  | 'file-download'
  | 'problem-report';

export interface RateWindow {
  limit: number;
  ttlMs: number;
  /** The key this window counts by. */
  key: (req: Request) => string;
  /** Counts by the client address (runs before the per-id windows); an office address skips it. */
  byIp?: boolean;
  /** One budget for every route of the class, not one per route. */
  shared?: boolean;
  /** The window does not apply to this request (it names nothing to count by). */
  skip?: (req: Request) => boolean;
  /**
   * Counts only the requests the route refused (4xx other than 429): any other answer, a refusal by
   * a limit among them, gives its hit back once sent. A request still in flight counts until then.
   */
  failuresOnly?: boolean;
}

/** Body fields used as keys are capped, so a flood of long made-up ids cannot grow the stores. */
const KEY_MAX_LENGTH = 128;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The first of the named body fields that holds text, whole; 'none' without one. */
const rawField = (req: Request, names: string[]) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  for (const name of names) {
    // eslint-disable-next-line security/detect-object-injection -- names are fixed field names of this file
    const value = Object.hasOwn(body, name) ? body[name] : undefined;
    if (typeof value === 'string') return value.trim().toLowerCase();
  }
  return 'none';
};
const field = (req: Request, ...names: string[]) =>
  rawField(req, names).slice(0, KEY_MAX_LENGTH);
/** The client address through `trust proxy`, IPv6 grouped by /56 so a /64 is one client. */
export const clientKey = (req: Request) => (req.ip ? ipKeyGenerator(req.ip) : 'unknown');
const ip = clientKey;
/**
 * A login id is counted in its normalized form (docs/architecture/AUTH.md, "Identities and
 * accounts": spaces, dashes and the country prefix removed, English digits), so spellings of one id
 * share one window.
 */
const loginId = (req: Request) => {
  // normalized whole and only then cut, so padding cannot push the id itself out of the key
  const raw = rawField(req, ['loginId', 'login', 'mobile', 'email']);
  if (raw === 'none') return raw;
  const id = normalizeLoginId(raw);
  return `${id.kind}:${id.value}`.slice(0, KEY_MAX_LENGTH);
};
/** The request a code belongs to when the body names none: the change request in the path. */
const pathRequest = (req: Request) =>
  `request:${String((req.params as Record<string, unknown> | undefined)?.requestId ?? 'none').slice(0, KEY_MAX_LENGTH)}`;
/** The code's address, the registration draft a resend names, or the change request in the path. */
const address = (req: Request) => {
  const value = field(req, 'address', 'mobile', 'email', 'registrationId');
  return value === 'none' ? pathRequest(req) : value;
};
const session = (req: Request) => currentContext()?.deviceSessionId ?? `ip:${ip(req)}`;
/** The refresh token starts with its session id, so refreshes count per session. */
const refreshSession = (req: Request) => {
  const match = /(?:^|;\s*)css_refresh=([0-9a-f-]{36})\./.exec(req.headers.cookie ?? '');
  return match?.[1] ? `sid:${match[1]}` : `ip:${ip(req)}`;
};
const caller = (req: Request) => currentContext()?.userId ?? `ip:${ip(req)}`;
/** The registration draft a request names; a start names none. */
const draftOf = (req: Request) => `draft:${field(req, 'registrationId')}`;
const isStart = (req: Request) => field(req, 'registrationId') === 'none';

/** Limits and keys per class (default and sync are proposals tuned before the field pilot). */
export const RATE_LIMITS: Record<RateLimitClass, RateWindow[]> = {
  // A login id has 10 tries a minute and 100 an hour, right or wrong. An address counts only the
  // failed sign-ins, so the volunteers of a union behind one carrier address all get in, while one
  // password tried across many login ids from one address is still refused at the 11th.
  login: [
    { limit: 10, ttlMs: MINUTE, key: (r) => `id:${loginId(r)}` },
    { limit: 100, ttlMs: HOUR, key: (r) => `id:${loginId(r)}` },
    { limit: 10, ttlMs: MINUTE, key: (r) => `ip:${ip(r)}`, byIp: true, failuresOnly: true },
    { limit: 100, ttlMs: HOUR, key: (r) => `ip:${ip(r)}`, byIp: true, failuresOnly: true },
  ],
  'otp-request': [
    { limit: 5, ttlMs: HOUR, key: address },
    { limit: 20, ttlMs: HOUR, key: ip, byIp: true },
  ],
  'otp-verify': [
    {
      limit: 5,
      ttlMs: HOUR,
      key: (r) => {
        const value = field(r, 'registrationId', 'loginId', 'otpId', 'requestId');
        return value === 'none' ? pathRequest(r) : value;
      },
    },
    { limit: 20, ttlMs: HOUR, key: ip, byIp: true },
  ],
  'password-reset': [
    // a reset names its login id; a change of a signed-in user names none and counts per user
    {
      limit: 5,
      ttlMs: HOUR,
      key: (r) => {
        const id = loginId(r);
        return id === 'none' ? `user:${caller(r)}` : id;
      },
    },
    { limit: 20, ttlMs: HOUR, key: ip, byIp: true },
  ],
  refresh: [{ limit: 60, ttlMs: HOUR, key: refreshSession }],
  'public-form': [{ limit: 20, ttlMs: HOUR, key: ip, byIp: true }],
  // Public reference data for the registration form.
  'reference-read': [{ limit: 300, ttlMs: HOUR, key: ip, byIp: true }],
  // Registration drafts and the team member's reference lookup. The
  // 5 lookups per draft and per NID and day are counted by the service after the draft token is
  // checked, so nobody without a draft can use up a volunteer's NID.
  // A start names nothing but its kind: a new draft spends the address's day. A submit names its
  // draft and counts by it, an hour and a day, so a new draft never resets the count of another.
  // An office address skips the address windows (`OfficeAddresses`).
  registration: [
    { limit: 10, ttlMs: DAY, key: ip, byIp: true, skip: (r) => !isStart(r) },
    { limit: 5, ttlMs: HOUR, key: draftOf, skip: isStart },
    { limit: 10, ttlMs: DAY, key: draftOf, skip: isStart },
    // made-up draft ids open windows of their own, so the submits of one address keep a day's cap
    { limit: 100, ttlMs: DAY, key: ip, byIp: true, skip: (r) => isStart(r) },
    { limit: 20, ttlMs: HOUR, key: ip, byIp: true },
  ],
  default: [{ limit: 600, ttlMs: MINUTE, key: caller }],
  // The nationwide volunteer and beneficiary lists, their counts and profiles are heavy reads:
  // a tighter budget per user, and one per address before it.
  list: [
    { limit: 600, ttlMs: MINUTE, key: (r) => `ip:${ip(r)}`, byIp: true, shared: true },
    { limit: 60, ttlMs: MINUTE, key: caller, shared: true },
  ],
  sync: [{ limit: 60, ttlMs: MINUTE, key: session }],
  // The parts of chunked uploads: one budget per user across every upload
  // (docs/architecture/FILES_AND_DOCUMENTS.md, "Upload pipeline").
  upload: [{ limit: 600, ttlMs: HOUR, key: caller, shared: true }],
  // The beneficiary lookup by NID or birth registration answers with a person's details, so trying
  // numbers must not pay: per user a minute and a day, and per address before them. The address
  // has room for 500 volunteers behind one carrier address each looking a family up every minute.
  lookup: [
    { limit: 600, ttlMs: MINUTE, key: (r) => `ip:${ip(r)}`, byIp: true, shared: true },
    { limit: 60, ttlMs: MINUTE, key: caller, shared: true },
    { limit: 600, ttlMs: DAY, key: caller, shared: true },
  ],
  // An export reads up to 100,000 rows in the worker: a person starts at most 30 an hour.
  export: [{ limit: 30, ttlMs: HOUR, key: caller, shared: true }],
  // A downloaded photo carries its place written into the file; a person saves at most 120 such
  // files an hour, each audited (the photo's content route keeps its own class).
  'file-download': [{ limit: 120, ttlMs: HOUR, key: caller, shared: true }],
  // A problem report reaches the central team: a person sends at most 10 an hour.
  'problem-report': [
    { limit: PROBLEM_REPORT_LIMITS.perHour, ttlMs: HOUR, key: caller, shared: true },
  ],
};
