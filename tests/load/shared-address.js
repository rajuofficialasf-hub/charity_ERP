// pnpm load:shared-address: many volunteers behind one address, as a union's phones may reach the
// server through one mobile operator's gateway. Each signs in and then looks families up, all from
// the same address, so the windows counted per address (the sign-in's and the lookup's) are what
// stops them; the run counts the answers refused by a limit instead of failing on them. LOAD_VUS
// (default 50) and LOAD_DURATION_S (default 180) change its size. It reads only: no row is saved.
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
const LOOKUP_EVERY_S = 5;

const limited = new Counter('limited');
const answered = new Counter('answered');

http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 429));

export const options = {
  scenarios: {
    shared: { executor: 'constant-vus', vus: VUS, duration: `${DURATION_S}s`, gracefulStop: '30s' },
  },
  thresholds: {
    checks: ['rate==1'],
    'limited{name:login}': ['count>=0'],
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
function tally(res, name) {
  check(res, { [`${name}: answered or limited`]: (r) => r.status === 200 || r.status === 429 });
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
  if (!phones[vu]) phones[vu] = new Phone(SHARED);
  const phone = phones[vu];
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
  out.stdout += ['login', 'lookup']
    .map(
      (name) =>
        `  ${name}: ${count(`answered{name:${name}}`)} answered, ${count(`limited{name:${name}}`)} refused by a limit`,
    )
    .join('\n');
  out.stdout += `\n  ${VUS} phones behind one address for ${DURATION_S} s\n`;
  return out;
}
