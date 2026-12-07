// k6 run tests/load/scenarios/distribution-day.js: the distribution day of tests/load/README.md.
// Each virtual user is one volunteer of the load data set with one phone: it signs in during the
// ramp, takes the cached data set and opens the day's screens, then spreads its day over the run:
// the rows of its waiting families through the sync batch (half one by one while online, the rest
// in one batch after a stretch offline), each row's photo through an upload session, identity
// lookups, one application sent through the batch and one online, the snapshot again when the app
// comes back to the front, and a token refresh. The settings come from the environment: BASE_URL,
// LOAD_PASSWORD, and LOAD_VUS, LOAD_RAMP_S, LOAD_DURATION_S, LOAD_FIRST_ACCOUNT to change the size.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { bodyOf, expect, Phone } from '../lib/client.js';
import { addressOf, between, freshMobile, freshNid, newId, now, today } from '../lib/ids.js';
import { uploadRowPhoto } from '../lib/photo.js';
import { accountOf, accounts, freshToken, refresh, signIn } from '../lib/session.js';

/** The rows a volunteer hands over on the day: the packages the seed gave each of them. */
const ROWS = 20;
/** Identity lookups of known families a volunteer makes besides those of the new applications. */
const KNOWN_LOOKUPS = 3;
/** Times the app comes back to the front and takes the changed data set. */
const SNAPSHOTS_AGAIN = 2;

const NAMES = ['Abdul Karim', 'Rahima Begum', 'Jamal Uddin', 'Salma Khatun', 'Nurul Islam'];
const FATHERS = ['Abdur Rahman', 'Mohammad Ali', 'Abul Kashem', 'Siddiqur Rahman'];

/** The size of a run from the environment, with the given defaults. */
export function settingsFrom(env, defaults) {
  const number = (name, fallback) => (env[name] === undefined ? fallback : Number(env[name]));
  const vus = number('LOAD_VUS', defaults.vus);
  return {
    vus,
    rampS: number('LOAD_RAMP_S', defaults.rampS),
    dayS: number('LOAD_DURATION_S', defaults.dayS),
    firstAccount: number('LOAD_FIRST_ACCOUNT', defaults.firstAccount ?? 0),
  };
}

/** The executor: every virtual user plays its one day once; the stagger is inside the day. */
export function scenarioOf(s) {
  return {
    executor: 'per-vu-iterations',
    vus: s.vus,
    iterations: 1,
    maxDuration: `${s.dayS + 300}s`,
    gracefulStop: '60s',
  };
}

/** The requests with a p95 target of section 2 of docs/NON_FUNCTIONAL_REQUIREMENTS.md. */
const TARGETS = {
  // the identity lookup
  lookup: 300,
  // an application's send, text only: its draft and send in one batch
  sync_application: 500,
  // an application's send, text only: the send of one made online
  application_submit: 500,
  // the day's rows saved, up to 50 a batch (inside the 2 s any sync batch has)
  sync_rows: 1000,
};
/** The other requests of the mix: reported, with no target of their own. */
const REPORTED = [
  'login',
  'refresh',
  'snapshot',
  'me_projects',
  'dispatches',
  'stock',
  'upload_start',
  'upload_part',
  'upload_finalize',
  'application_create',
];
export const NAMES_REPORTED = [...Object.keys(TARGETS), ...REPORTED];

/**
 * The thresholds: the error rate the load test must stay under (0.5 %) and the targets above; with `strict` false (the smoke
 * run) every check must pass and no request fail, and the times are only reported.
 */
export function thresholdsOf(strict) {
  const out = strict
    ? { http_req_failed: ['rate<0.005'], checks: ['rate>0.995'] }
    : { http_req_failed: ['rate==0'], checks: ['rate==1'] };
  for (const name of NAMES_REPORTED) {
    out[`http_req_duration{name:${name}}`] =
      strict && TARGETS[name] ? [`p(95)<${TARGETS[name]}`] : ['p(95)>=0'];
    out[`http_reqs{name:${name}}`] = ['count>=0'];
  }
  return out;
}

/** The cached data set, page by page; null when a page failed. */
function snapshot(phone, last) {
  let since = last ? last.nextSince : null;
  let afterId = null;
  let first = null;
  for (;;) {
    const query = [since && `since=${encodeURIComponent(since)}`, afterId && `afterId=${afterId}`]
      .filter(Boolean)
      .join('&');
    const res = phone.get(
      `/sync/snapshot${query ? `?${query}` : ''}`,
      'snapshot',
      last && last.etag && !afterId ? { 'If-None-Match': last.etag } : {},
    );
    if (res.status === 304) return last;
    const body = expect(
      res,
      'snapshot',
      [200],
      (b) => b && b.data && Array.isArray(b.data.projects),
    );
    if (!body) return null;
    first = first || { etag: res.headers.Etag, distribution: body.data.distribution };
    if (!body.data.hasMore) return Object.assign(first, { nextSince: body.data.nextSince });
    since = body.data.nextSince;
    afterId = body.data.nextAfterId;
  }
}

/** The day's screens: my projects, then the receipt page and its remaining card. */
function dayReads(phone, projectId) {
  expect(
    phone.get('/me/projects', 'me_projects'),
    'me_projects',
    [200],
    (b) => b && Array.isArray(b.data),
  );
  expect(
    phone.get(`/me/projects/${projectId}/dispatches`, 'dispatches'),
    'dispatches',
    [200],
    (b) => b && Array.isArray(b.data),
  );
  expect(
    phone.get(`/me/projects/${projectId}/stock`, 'stock'),
    'stock',
    [200],
    (b) => b && b.data && typeof b.data.remaining === 'number',
  );
}

/**
 * One batch of the outbox; the results by clientUuid when every record synced and `holds` (given
 * them) is true, else null.
 */
function sendBatch(phone, records, name, holds) {
  const res = phone.json(
    'POST',
    '/sync/batch',
    { deviceTime: now(), records, pendingAfter: 0 },
    name,
    { 'Idempotency-Key': newId() },
  );
  const body = expect(
    res,
    name,
    [200],
    (b) =>
      b &&
      b.data &&
      Array.isArray(b.data.results) &&
      b.data.results.length === records.length &&
      b.data.results.every((r) => r.result === 'synced') &&
      (!holds || holds(Object.fromEntries(b.data.results.map((r) => [r.clientUuid, r])))),
  );
  if (!body) {
    const results = bodyOf(res);
    const codes =
      results && results.data && Array.isArray(results.data.results)
        ? results.data.results.map((r) => r.code).filter(Boolean)
        : [];
    if (codes.length) console.warn(`${name} records failed: ${[...new Set(codes)].join(' ')}`);
    return null;
  }
  return Object.fromEntries(body.data.results.map((r) => [r.clientUuid, r]));
}

/** A row of a family the volunteer handed the package to, with its one photo. */
function rowRecord(projectId, applicationId) {
  const at = now();
  return {
    clientUuid: newId(),
    kind: 'distribution_row',
    target: applicationId,
    projectId,
    payload: { outcome: 'distributed', on: today(), photoCount: 1 },
    clientCreatedAt: at,
    clientUpdatedAt: at,
  };
}

/** Rows sent together, then each row's photo: text first, photos after (OFFLINE_SYNC.md). */
async function saveRows(phone, projectId, applicationIds, name) {
  const records = applicationIds.map((id) => rowRecord(projectId, id));
  const results = sendBatch(phone, records, name);
  if (!results) return;
  for (const record of records) await uploadRowPhoto(phone, results[record.clientUuid].serverId);
}

/** The answers of the load form: the demo ready form's identity questions and family size. */
function answersOf(account, nid, vu, n) {
  const { divisionId, districtId, upazilaId, unionId } = account.address;
  const text = (v) => ({ t: 'short_text', v });
  return [
    { fieldKey: 'nid_or_birth_reg', value: text(nid) },
    { fieldKey: 'name', value: text(NAMES[(vu + n) % NAMES.length]) },
    { fieldKey: 'father_or_husband_name', value: text(FATHERS[(vu + n) % FATHERS.length]) },
    { fieldKey: 'mobile', value: { t: 'phone', v: freshMobile(vu, n) } },
    { fieldKey: 'gender', value: { t: 'single_select', v: n % 2 ? 'female' : 'male' } },
    {
      fieldKey: 'address',
      value: {
        t: 'bd_address',
        division_id: divisionId,
        district_id: districtId,
        upazila_id: upazilaId,
        union_id: unionId,
      },
    },
    { fieldKey: 'village', value: text('Load Para') },
    { fieldKey: 'family_size', value: { t: 'number', v: between(2, 8) } },
  ];
}

/** The identity lookup of a number; `found` is what the answer must say. */
function lookup(phone, projectId, nid, found) {
  return expect(
    phone.json('POST', '/beneficiaries/lookup', { nid, projectId }, 'lookup'),
    'lookup',
    [200],
    (b) => b && b.data && b.data.found === found,
  );
}

/** A new application through the outbox: its draft and its send in one batch. */
function applyThroughBatch(phone, account, vu, n) {
  const nid = freshNid(7, vu, n);
  if (!lookup(phone, account.projectId, nid, false)) return;
  const at = now();
  const common = {
    projectId: account.projectId,
    formVersionId: account.formVersionId,
    clientCreatedAt: at,
    clientUpdatedAt: at,
  };
  const draft = Object.assign(
    { clientUuid: newId(), kind: 'application_draft', target: null },
    common,
    { payload: { answers: answersOf(account, nid, vu, n) } },
  );
  const submit = Object.assign(
    {
      clientUuid: newId(),
      kind: 'application_submit',
      target: null,
      dependencies: [draft.clientUuid],
    },
    common,
    { payload: {} },
  );
  sendBatch(
    phone,
    [draft, submit],
    'sync_application',
    (results) => (results[submit.clientUuid] || {}).status === 'submitted',
  );
}

/** A new application made online: the draft, then its send with the draft's version. */
function applyOnline(phone, account, vu, n) {
  const nid = freshNid(7, vu, n);
  if (!lookup(phone, account.projectId, nid, false)) return;
  const created = expect(
    phone.json(
      'POST',
      `/projects/${account.projectId}/applications`,
      {
        clientUuid: newId(),
        clientCreatedAt: now(),
        projectId: account.projectId,
        formVersionId: account.formVersionId,
        answers: answersOf(account, nid, vu, n),
      },
      'application_create',
    ),
    'application_create',
    [201],
    (b) => b && b.data && b.data.id && b.meta && b.meta.etag,
  );
  if (!created) return;
  expect(
    phone.json(
      'POST',
      `/applications/${created.data.id}/actions/submit`,
      {},
      'application_submit',
      {
        'If-Match': created.meta.etag,
      },
    ),
    'application_submit',
    [200],
    (b) => b && b.data && b.data.status === 'submitted',
  );
}

/** The steps of the day after the morning's sign-in and reads, in the order the volunteer works. */
function stepsOf(phone, account, vu, waiting) {
  const rows = waiting.slice(0, ROWS);
  const online = rows.slice(0, Math.ceil(rows.length / 2));
  const offline = rows.slice(online.length);
  const steps = online.map((id) => () => saveRows(phone, account.projectId, [id], 'sync_rows'));
  const others = [];
  // a volunteer with no families of their own on the list looks none up
  for (let i = 0; i < Math.min(KNOWN_LOOKUPS, account.applications.length); i += 1) {
    const family = account.applications[(vu + i) % account.applications.length];
    others.push(() => lookup(phone, account.projectId, family.nid, true));
  }
  others.push(() => applyThroughBatch(phone, account, vu, 1));
  others.push(() => applyOnline(phone, account, vu, 2));
  others.push(() => refresh(phone));
  for (let i = 0; i < SNAPSHOTS_AGAIN; i += 1) others.push('snapshot');
  // the other work between the rows, evenly
  others.forEach((step, i) => {
    steps.splice(
      Math.round(((i + 1) * (steps.length + others.length)) / (others.length + 1)),
      0,
      step,
    );
  });
  // the stretch without network ends two thirds into the day
  if (offline.length)
    steps.splice(Math.round((steps.length * 2) / 3), 0, () =>
      saveRows(phone, account.projectId, offline, 'sync_rows'),
    );
  return steps;
}

/** Waits a share of the time left, with some spread, so the day fills the run. */
function pace(endAt, stepsLeft) {
  const share = Math.max(0, endAt - Date.now()) / (stepsLeft + 1);
  sleep((share * (0.5 + Math.random())) / 1000);
}

/** The day of one virtual user. */
export async function playDay(s) {
  const vu = exec.vu.idInTest;
  const account = accountOf(vu, s.firstAccount);
  const phone = new Phone(addressOf(vu));
  const endAt = Date.now() + s.dayS * 1000;
  // the sign-ins spread over the ramp
  sleep(((vu - 1) / s.vus) * s.rampS);
  if (!signIn(phone, account.loginId)) return;
  let data = snapshot(phone, null);
  if (!data) return;
  dayReads(phone, account.projectId);
  const mine = (data.distribution || []).find((d) => d.projectId === account.projectId);
  // a family handed its package in an earlier run waits only for the photo
  const waiting = mine
    ? mine.waiting.filter((w) => w.outcome !== 'distributed').map((w) => w.applicationId)
    : [];
  const steps = stepsOf(phone, account, vu, waiting);
  for (let i = 0; i < steps.length; i += 1) {
    pace(endAt, steps.length - i);
    freshToken(phone);
    if (steps[i] === 'snapshot') data = snapshot(phone, data) || data;
    else await steps[i]();
  }
}

/** The run's own lines: each request's count and p95 against its target, the error and check rates. */
export function summaryOf(data, label) {
  const metric = (name) => (data.metrics[name] ? data.metrics[name].values : null);
  const lines = [`${label}: ${new Date().toISOString()}`];
  for (const name of NAMES_REPORTED) {
    const time = metric(`http_req_duration{name:${name}}`);
    const count = metric(`http_reqs{name:${name}}`);
    if (!count || !count.count) continue;
    const target = TARGETS[name] ? `target ${TARGETS[name]} ms` : 'no target';
    lines.push(
      `  ${name.padEnd(20)} n=${String(count.count).padStart(7)}  p95=${time['p(95)'].toFixed(0).padStart(6)} ms  ${target}`,
    );
  }
  const reqs = metric('http_reqs');
  const failed = metric('http_req_failed');
  const checks = metric('checks');
  lines.push(
    `  requests ${reqs ? reqs.count : 0} (${reqs ? reqs.rate.toFixed(1) : 0}/s), failed ${failed ? (failed.rate * 100).toFixed(2) : 0} %, checks passed ${checks ? (checks.rate * 100).toFixed(2) : 0} %`,
  );
  const crossed = Object.entries(data.metrics)
    .filter(([, m]) => m.thresholds && Object.values(m.thresholds).some((t) => !t.ok))
    .map(([name]) => name);
  lines.push(
    crossed.length ? `  thresholds crossed: ${crossed.join(', ')}` : '  every threshold held',
  );
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return {
    stdout: `${lines.join('\n')}\n`,
    [`test-results/load/${stamp}-${label}.json`]: JSON.stringify(data, null, 1),
  };
}

const SETTINGS = settingsFrom(__ENV, { vus: 2000, rampS: 600, dayS: 1800 });

export const options = {
  scenarios: { day: scenarioOf(SETTINGS) },
  thresholds: thresholdsOf(true),
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  return playDay(SETTINGS);
}

export function handleSummary(data) {
  return summaryOf(data, 'distribution-day');
}

// the accounts file is read once for all virtual users; a run larger than it reuses accounts
if (SETTINGS.vus > accounts.length)
  console.warn(`LOAD_VUS ${SETTINGS.vus} is more than the ${accounts.length} accounts`);
