// The phone's requests: the address the run goes to, the headers every call carries, and the check
// of each answer. A run refuses, before its first request, an address that is not this machine
// unless LOAD_ALLOW_HOST names its host exactly, so a mistyped address cannot send the whole load to
// a shared server. Nothing here prints a request's or an answer's body or headers: a failed check
// prints the request's name, its status and, when the answer has one, its error code.
import { check } from 'k6';
import http from 'k6/http';

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

/** The host of an http(s) address, or null when it is not one. */
export function hostOf(url) {
  const scheme = /^https?:\/\//i.exec(url);
  if (!scheme) return null;
  const authority = url.slice(scheme[0].length).split(/[/?#]/)[0].toLowerCase();
  // an IPv6 host keeps its brackets; any other drops its port
  const host = authority.startsWith('[')
    ? authority.slice(0, authority.indexOf(']') + 1)
    : authority.split(':')[0];
  return host && !host.includes('@') ? host : null;
}

/** The address of the API, checked; throws (and so ends the run before any request) otherwise. */
export function targetOf(env) {
  const base = (env.BASE_URL || 'http://127.0.0.1:4200').replace(/\/+$/, '');
  const host = hostOf(base);
  if (!host) throw new Error(`BASE_URL is not an http(s) address`);
  if (!LOCAL_HOSTS.includes(host) && env.LOAD_ALLOW_HOST !== host)
    throw new Error(
      `BASE_URL names the host ${host}, which is not this machine; set LOAD_ALLOW_HOST=${host} to run against it on purpose`,
    );
  return base;
}

export const BASE = targetOf(__ENV);
export const API = `${BASE}/api/v1`;
/** The app's own origin, which every write must name (the API refuses any other). */
export const ORIGIN = __ENV.LOAD_ORIGIN || 'http://127.0.0.1:3000';

/**
 * A phone's connection: its address, the access token once signed in, and the calls with their
 * name tags.
 */
export class Phone {
  constructor(address) {
    this.address = address;
    this.token = null;
  }

  headers(extra, write) {
    return Object.assign(
      { 'X-Forwarded-For': this.address },
      write ? { Origin: ORIGIN } : {},
      this.token ? { Authorization: `Bearer ${this.token}` } : {},
      extra,
    );
  }

  get(path, name, extra) {
    return http.get(`${API}${path}`, { headers: this.headers(extra, false), tags: { name } });
  }

  json(method, path, body, name, extra) {
    return http.request(method, `${API}${path}`, body === undefined ? null : JSON.stringify(body), {
      headers: this.headers(
        Object.assign(body === undefined ? {} : { 'Content-Type': 'application/json' }, extra),
        true,
      ),
      tags: { name },
    });
  }

  bytes(path, data, name) {
    return http.put(`${API}${path}`, data, {
      headers: this.headers({ 'Content-Type': 'application/octet-stream' }, true),
      tags: { name },
    });
  }
}

/** The answer's JSON, or null when it has none. */
export function bodyOf(res) {
  try {
    return res.body ? JSON.parse(res.body) : null;
  } catch {
    return null;
  }
}

/**
 * Checks an answer: the expected status and what the body must hold. A failure prints the name,
 * the status and the error code only. Returns the parsed body when the check passed, else null.
 */
export function expect(res, name, statuses, holds) {
  const body = bodyOf(res);
  const statusOk = statuses.includes(res.status);
  const bodyOk = statusOk && (!holds || Boolean(holds(body)));
  check(res, {
    [`${name}: status`]: () => statusOk,
    [`${name}: body`]: () => bodyOk,
  });
  if (!bodyOk) {
    const code = body && body.error ? body.error.code : '';
    console.warn(`${name} failed: ${res.status} ${code}`.trim());
  }
  return bodyOk ? body : null;
}
