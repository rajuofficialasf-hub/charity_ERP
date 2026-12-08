// pnpm load:shared-address: many volunteers behind one address, as a union's phones may reach the
// server through one mobile operator's gateway. Each signs in and then looks families up, all from
// the same address, so the windows counted per address (the sign-in's and the lookup's) are what
// stops them; the run counts the answers refused by a limit instead of failing on them. LOAD_VUS
// (default 50) and LOAD_DURATION_S (default 180) change its size. A union's morning instead of a
// burst: LOAD_RAMP_S spreads each phone's sign-in at a random moment of that many seconds (default
// 0, every phone at once), LOAD_TYPO_EVERY makes every n-th phone send a wrong password once before
// the right one (default 0, none), and LOAD_LOOKUP_EVERY_S is the pace of each phone's lookups
// (default 5). It reads only: no row is saved.
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { expect, Phone } from './lib/client.js';
import { accountOf } from './lib/session.js';
import { summaryOf } from './scenarios/distribution-day.js';

const VUS = Number(__ENV.LOAD_VUS || 50);
const DURATION_S = Number(__ENV.LOAD_DURATION_S || 180);
/** The accounts in the middle of the list, away from the smoke run's and the full run's first. */
const FIRST = Number(__ENV.LOAD_FIRST_ACCOUNT || 1000);
/** The one address every phone of this run arrives from. */
const SHARED = '10.255.255.254';
/** A lookup every few seconds per phone: a volunteer at a door checking one family after another. */
const LOOKUP_EVERY_S = Number(__ENV.LOAD_LOOKUP_EVERY_S || 5);
/** The seconds over which the phones sign in, each at a random moment; 0 signs every phone in at once. */
const RAMP_S = Number(__ENV.LOAD_RAMP_S || 0);
/** Every n-th phone mistypes its password once; 0 means nobody does. */
const TYPO_EVERY = Number(__ENV.LOAD_TYPO_EVERY || 0);
/** How long a phone waits after a wrong password before it tries again. */
const RETYPE_S = 5;

const limited = new Counter('limited');
const answered = new Counter('answered');

http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 401, 429));

export const options = {
  scenarios: {
    shared: { executor: 'constant-vus', vus: VUS, duration: `${DURATION_S}s`, gracefulStop: '30s' },
  },
  thresholds: {
    checks: ['rate==1'],
    'limited{name:login}': ['count>=0'],
    'limited{name:login-typo}': ['count>=0'],
    'answered{name:login-typo}': ['count>=0'],
    'limited{name:lookup}': ['count>=0'],
    'answered{name:login}': ['count>=0'],
    'answered{name:lookup}': ['count>=0'],
    'http_req_duration{name:login}': ['p(95)>=0'],
    'http_req_duration{name:lookup}': ['p(95)>=0'],
    'http_reqs{name:login}': ['count>=0'],
    'http_reqs{name:lookup}': ['count>=0'],
  },
};

/** Counts an answer as answered or refused by a limit; the seconds to wait when refused. */
function tally(res, name, expected = 200) {
  check(res, {
    [`${name}: answered or limited`]: (r) => r.status === expected || r.status === 429,
  });
  if (res.status === 429) {
    limited.add(1, { name });
    return Number(res.headers['Retry-After'] || 60);
  }
  answered.add(1, { name });
  return 0;
}

const phones = {};

export default function () {
  const vu = exec.vu.idInTest;
  const account = accountOf(vu, FIRST);
  if (!phones[vu]) {
    phones[vu] = new Phone(SHARED);
    phones[vu].typo = TYPO_EVERY > 0 && vu % TYPO_EVERY === 0;
    // the phone comes in at its own moment of the morning
    if (RAMP_S) return sleep(Math.random() * RAMP_S);
  }
  const phone = phones[vu];
  if (!phone.token && phone.typo) {
    const res = phone.json(
      'POST',
      '/auth/login',
      {
        loginId: account.loginId,
        password: `${__ENV.LOAD_PASSWORD}-typo`,
        device: { platform: 'android' },
      },
      'login-typo',
    );
    const wait = tally(res, 'login-typo', 401);
    if (!wait) phone.typo = false;
    return sleep(wait || RETYPE_S);
  }
  if (!phone.token) {
    const res = phone.json(
      'POST',
      '/auth/login',
      { loginId: account.loginId, password: __ENV.LOAD_PASSWORD, device: { platform: 'android' } },
      'login',
    );
    const wait = tally(res, 'login');
    if (wait) return sleep(wait);
    const body = expect(res, 'login', [200], (b) => b && b.data && b.data.accessToken);
    if (body) phone.token = body.data.accessToken;
    return sleep(LOOKUP_EVERY_S);
  }
  const family = account.applications[exec.vu.iterationInScenario % account.applications.length];
  const res = phone.json(
    'POST',
    '/beneficiaries/lookup',
    { nid: family.nid, projectId: account.projectId },
    'lookup',
  );
  const wait = tally(res, 'lookup');
  sleep(wait || LOOKUP_EVERY_S);
}

export function handleSummary(data) {
  const out = summaryOf(data, 'shared-address');
  const count = (name) => {
    const m = data.metrics[name];
    return m ? m.values.count : 0;
  };
  out.stdout += ['login', 'login-typo', 'lookup']
    .map(
      (name) =>
        `  ${name}: ${count(`answered{name:${name}}`)} answered, ${count(`limited{name:${name}}`)} refused by a limit`,
    )
    .join('\n');
  out.stdout += `\n  ${VUS} phones behind one address for ${DURATION_S} s, signing in over ${RAMP_S} s, every ${TYPO_EVERY || 'no'}-th mistyping once, a lookup every ${LOOKUP_EVERY_S} s\n`;
  return out;
}
