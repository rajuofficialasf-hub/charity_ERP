// A volunteer's sign-in: the load accounts the seed wrote, the password handed in from outside, the
// sign-in itself, and the refresh of the access token through the rotating cookie, as the web app
// does it (apps/web/src/api/client.ts).
import { SharedArray } from 'k6/data';
import http from 'k6/http';
import { API, expect } from './client.js';

/** The accounts of the load data set: sign-in, session, form version, union and families. */
export const accounts = new SharedArray('accounts', () =>
  JSON.parse(open('../.data/accounts.json')),
);

if (!__ENV.LOAD_PASSWORD) throw new Error('LOAD_PASSWORD is not set');
const PASSWORD = __ENV.LOAD_PASSWORD;

/** How long before its end an access token is renewed. */
const RENEW_BEFORE_MS = 60_000;

/** The account of a virtual user: the run's first account plus its number, round the list. */
export function accountOf(vu, first) {
  return accounts[(first + vu - 1) % accounts.length];
}

/** The sign-in request of a phone, with the accounts' password unless another is given. */
export function loginRequest(phone, loginId, name = 'login', password = PASSWORD) {
  return phone.json(
    'POST',
    '/auth/login',
    {
      loginId,
      password,
      device: { name: 'Load test phone', platform: 'android', appVersion: 'load' },
    },
    name,
  );
}

/** Signs the phone in; true when it holds a token after. */
export function signIn(phone, loginId) {
  const res = loginRequest(phone, loginId);
  const body = expect(
    res,
    'login',
    [200],
    (b) => b && b.data && typeof b.data.accessToken === 'string',
  );
  if (!body) return false;
  phone.token = body.data.accessToken;
  phone.expiresAt = Date.parse(body.data.expiresAt);
  return true;
}

/** The CSRF token the sign-in left in the cookie jar, for the refresh. */
function csrfToken() {
  const jar = http.cookieJar().cookiesForURL(`${API}/auth/refresh`);
  const value = jar.css_csrf && jar.css_csrf[0];
  return value ? decodeURIComponent(value) : null;
}

/** Renews the access token through the refresh cookie; true on success. */
export function refresh(phone) {
  const csrf = csrfToken();
  const res = phone.json(
    'POST',
    '/auth/refresh',
    undefined,
    'refresh',
    csrf ? { 'X-CSRF-Token': csrf } : {},
  );
  const body = expect(
    res,
    'refresh',
    [200],
    (b) => b && b.data && typeof b.data.accessToken === 'string',
  );
  if (!body) return false;
  phone.token = body.data.accessToken;
  phone.expiresAt = Date.parse(body.data.expiresAt);
  return true;
}

/** Renews the token when it ends within the minute, as the phone does before a flush. */
export function freshToken(phone) {
  if (phone.expiresAt - Date.now() < RENEW_BEFORE_MS) refresh(phone);
}
