// The address a run goes to. A run refuses, before its first request, an address that is not this
// machine unless LOAD_ALLOW_HOST names its host exactly, so a mistyped or pasted address cannot send
// the whole load, and the accounts' password with it, to a shared server. Plain JavaScript with no
// k6 module, so the API's unit tests check it too.

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * The host of an http(s) address, or null when it is not one. The part after the scheme must be a
 * host name or bracketed IPv6 address with an optional port and nothing else: a user name before
 * an @, a backslash or a space makes the address unreadable, since a client would send it elsewhere
 * than the text seems to say.
 */
export function hostOf(url) {
  const scheme = /^https?:\/\//i.exec(url);
  if (!scheme) return null;
  const authority = url.slice(scheme[0].length).split(/[/?#]/)[0].toLowerCase();
  // the host ends at the IPv6 address's closing bracket, or else at the first colon
  const bracket = authority.startsWith('[') ? authority.indexOf(']') + 1 : 0;
  const end = bracket || authority.indexOf(':');
  const host = end > 0 ? authority.slice(0, end) : authority;
  const port = end > 0 ? authority.slice(end) : '';
  const hostOk = bracket ? /^\[[0-9a-f:.]+\]$/.test(host) : /^[a-z0-9.-]+$/.test(host);
  return hostOk && (port === '' || /^:[0-9]{1,5}$/.test(port)) ? host : null;
}

/** The address of the API without a trailing slash, or an error naming why it is refused. */
export function targetOf(env) {
  const base = (env.BASE_URL || 'http://127.0.0.1:4200').replace(/\/+$/, '');
  const host = hostOf(base);
  if (!host) throw new Error('BASE_URL is not a plain http(s) address of a host and a port');
  const allowed = (env.LOAD_ALLOW_HOST || '').toLowerCase();
  if (!LOCAL_HOSTS.includes(host) && allowed !== host)
    throw new Error(
      `BASE_URL names the host ${host}, which is not this machine; set LOAD_ALLOW_HOST=${host} to run against it on purpose`,
    );
  return base;
}
