// pnpm --filter @css/api perf:statements [--explain-over <ms>] [--account <n>] [--list <request>]:
// counts the SQL
// statements of one call of each request of the distribution-day mix and of the volunteer's
// screens (docs/testing/LOAD_TEST.md, "The statement count"), on the load database css_erp_perf_load.
// The real app (createApp on createContainer, the access check, validation, service and audit of
// every route) answers each request through Supertest, with a Prisma client whose query events are
// counted. A request is called at two sizes where it has them (a batch of 2 and of 10 rows, of 1
// and of 3 applications, a list page of 5 and of 25, a snapshot from nothing and from a recent
// point); a count that grows with the size marks a statement made per row. Reads are called once
// to warm up and counted the second time; a write is counted once, after a write of its kind warmed
// it up. With --explain-over the slowest read of each call over that time is run again under
// EXPLAIN (ANALYZE, BUFFERS); --list prints every statement of the calls whose request name holds
// that text, shortened, with its time. It signs in as one load account (--account, default 1975, outside the
// smoke runs' and away from the start of the full run) and spends 13 of its rows and 5 new
// applications; the rate limits are relaxed, since one caller makes every call here.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { uuidv7 } from '@css/shared';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { closeContainer, createContainer } from '../src/container.js';
import type { PrismaService } from '../src/core/prisma.service.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { loadDatabase, loadPassword } from './load-db.js';
import { loggedStatement } from './perf-sql.js';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};
/** The report goes to stdout (console.log is kept out of the code by the lint rules). */
const out = (line = '') => process.stdout.write(`${line}\n`);
const EXPLAIN_OVER = arg('--explain-over', Number.POSITIVE_INFINITY);
const ACCOUNT = arg('--account', 1975);
const LIST = process.argv.includes('--list')
  ? (process.argv[process.argv.indexOf('--list') + 1] ?? '')
  : null;

const DATA = resolve(import.meta.dirname, '../../../tests/load/.data');
const { url } = loadDatabase('perf:statements');
const password = loadPassword('perf:statements');
const storageRoot = mkdtempSync(join(tmpdir(), 'css-statements-storage-'));
const secret = () => randomBytes(36).toString('base64url');
const env = loadEnv({
  NODE_ENV: 'development',
  DATABASE_URL: url,
  LOG_LEVEL: 'silent',
  STORAGE_DRIVER: 'nas',
  STORAGE_ROOT: storageRoot,
  FILE_SCANNER: 'skip',
  JOBS_INLINE: 'false',
  AUTH_COOKIE_SECURE: 'false',
  RATE_LIMITS_RELAXED: 'true',
  CURSOR_SECRET: secret(),
  JWT_SECRET: secret(),
  AUTH_CSRF_SECRET: secret(),
  OTP_SECRET: secret(),
  LOCAL_KEY_SECRET: secret(),
});
const ORIGIN = new URL(env.APP_ORIGIN).origin;

interface Statement {
  query: string;
  params: string;
  duration: number;
}
let captured: Statement[] | null = null;
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
  log: [{ emit: 'event', level: 'query' }],
});
prisma.$on('query', (e) => {
  captured?.push({ query: e.query, params: e.params, duration: Number(e.duration) });
});
const container = createContainer(env, {
  overrides: { prisma: prisma as unknown as PrismaService },
});
const { app } = createApp(container);

interface Account {
  loginId: string;
  projectId: string;
  formVersionId: string;
  address: { divisionId: string; districtId: string; upazilaId: string; unionId: string };
  applications: { id: string; nid: string }[];
}
const accounts = JSON.parse(readFileSync(join(DATA, 'accounts.json'), 'utf8')) as Account[];
function accountAt(n: number): Account {
  const found = accounts[n];
  if (!found) throw new Error(`perf:statements: there is no account ${n}`);
  return found;
}
const account = accountAt(ACCOUNT);
const photo = readFileSync(join(DATA, 'photo.jpg'));

let token = '';
let cookies = '';
let csrf = '';

type Call = () => request.Test;
const get = (path: string) => () =>
  request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
const post =
  (path: string, body?: object, headers: Record<string, string> = {}) =>
  () => {
    const req = request(app)
      .post(`/api/v1${path}`)
      .set('Origin', ORIGIN)
      .set('Authorization', `Bearer ${token}`)
      .set(headers);
    return body === undefined ? req : req.send(body);
  };

interface Counted {
  name: string;
  size: string;
  statements: number;
  reads: number;
  ms: number;
  slowest: Statement | null;
  status: number;
  all: Statement[];
}
const results: Counted[] = [];

/** One counted call: its statements, the reads among them, its time and its slowest read. */
async function count(name: string, size: string, call: Call, ok: number[] = [200]) {
  captured = [];
  const start = performance.now();
  const res = await call();
  const ms = Math.round(performance.now() - start);
  const statements = captured;
  captured = null;
  if (!ok.includes(res.status))
    throw new Error(`perf:statements: ${name} (${size}) answered ${res.status}`);
  const reads = statements.filter((s) => /^\s*(SELECT|WITH)\b/i.test(s.query));
  const slowest = reads.reduce<Statement | null>(
    (a, s) => (!a || s.duration > a.duration ? s : a),
    null,
  );
  results.push({
    name,
    size,
    statements: statements.length,
    reads: reads.length,
    ms,
    slowest,
    status: res.status,
    all: statements,
  });
  return res;
}

/** A read, warmed up once and then counted. */
async function read(name: string, size: string, call: Call) {
  await call();
  return count(name, size, call);
}

const now = () => new Date().toISOString();
const today = () => new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);

/** The photo with a comment segment only this upload carries, as the k6 scenarios make it. */
function uniquePhoto(): Buffer {
  const text = Buffer.from(`load ${uuidv7()}`, 'ascii');
  const length = text.length + 2;
  return Buffer.concat([
    photo.subarray(0, 2),
    Buffer.from([0xff, 0xfe, length >> 8, length & 255]),
    text,
    photo.subarray(2),
  ]);
}

const rowRecord = (applicationId: string) => ({
  clientUuid: uuidv7(),
  kind: 'distribution_row',
  target: applicationId,
  projectId: account.projectId,
  payload: { outcome: 'distributed', on: today(), photoCount: 1 },
  clientCreatedAt: now(),
  clientUpdatedAt: now(),
});

const batch = (records: object[]) =>
  post(
    '/sync/batch',
    { deviceTime: now(), records, pendingAfter: 0 },
    { 'Idempotency-Key': uuidv7() },
  );

let nidCounter = 0;
/** An identity number no profile holds: 13 digits, a length the data set does not use. */
const freshNid = () =>
  `6${String(ACCOUNT).padStart(4, '0')}${String((nidCounter += 1)).padStart(2, '0')}${String(Date.now() % 1_000_000).padStart(6, '0')}`;

function answers(nid: string) {
  const a = account.address;
  return [
    { fieldKey: 'nid_or_birth_reg', value: { t: 'short_text', v: nid } },
    { fieldKey: 'name', value: { t: 'short_text', v: 'Abdul Karim' } },
    { fieldKey: 'father_or_husband_name', value: { t: 'short_text', v: 'Abdur Rahman' } },
    {
      fieldKey: 'mobile',
      value: { t: 'phone', v: `0190${String(ACCOUNT).padStart(4, '0')}${nid.slice(-3)}` },
    },
    { fieldKey: 'gender', value: { t: 'single_select', v: 'male' } },
    {
      fieldKey: 'address',
      value: {
        t: 'bd_address',
        division_id: a.divisionId,
        district_id: a.districtId,
        upazila_id: a.upazilaId,
        union_id: a.unionId,
      },
    },
    { fieldKey: 'village', value: { t: 'short_text', v: 'Load Para' } },
    { fieldKey: 'family_size', value: { t: 'number', v: 4 } },
  ];
}

function applicationRecords(n: number) {
  return Array.from({ length: n }).flatMap(() => {
    const draft = {
      clientUuid: uuidv7(),
      kind: 'application_draft',
      target: null,
      projectId: account.projectId,
      formVersionId: account.formVersionId,
      payload: { answers: answers(freshNid()) },
      clientCreatedAt: now(),
      clientUpdatedAt: now(),
    };
    return [
      draft,
      {
        ...draft,
        clientUuid: uuidv7(),
        kind: 'application_submit',
        payload: {},
        dependencies: [draft.clientUuid],
      },
    ];
  });
}

/** The rows' answers must all be synced; returns each row's activity id. */
function synced(res: request.Response, what: string): string[] {
  const rows = (
    res.body as { data: { results: { result: string; serverId: string; code?: string }[] } }
  ).data.results;
  const failed = rows.filter((r) => r.result !== 'synced');
  if (failed.length)
    throw new Error(`perf:statements: ${what}: ${failed.map((r) => r.code).join(' ')}`);
  return rows.map((r) => r.serverId);
}

async function uploadPhoto(activityId: string, counted: boolean) {
  const bytes = uniquePhoto();
  const body = {
    clientUuid: uuidv7(),
    kind: 'distribution_proof',
    entityType: 'activity',
    entityId: activityId,
    slot: 'distribution_proof',
    mime: 'image/jpeg',
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    capturedAt: now(),
    source: 'camera',
  };
  const step = (name: string, call: Call, ok: number[]) =>
    counted ? count(name, '1 photo', call, ok) : call();
  const created = await step('upload start', post('/upload-sessions', body), [201]);
  const { id, partCount, chunkSize } = (
    created.body as { data: { id: string; partCount: number; chunkSize: number } }
  ).data;
  for (let n = 1; n <= partCount; n += 1)
    await step(
      'upload part',
      () =>
        request(app)
          .put(`/api/v1/upload-sessions/${id}/parts/${n}`)
          .set('Origin', ORIGIN)
          .set('Authorization', `Bearer ${token}`)
          .set('Content-Type', 'application/octet-stream')
          .send(bytes.subarray((n - 1) * chunkSize, n * chunkSize)),
      [200],
    );
  await step('upload finalize', post(`/upload-sessions/${id}/finalize`), [201]);
}

async function main(): Promise<void> {
  const login = await count(
    'login',
    '1',
    post('/auth/login', {
      loginId: account.loginId,
      password,
      device: { name: 'Statement count', platform: 'android', appVersion: 'load' },
    }),
  );
  token = (login.body as { data: { accessToken: string } }).data.accessToken;
  const set = ([] as string[]).concat(login.headers['set-cookie'] ?? []);
  cookies = set.map((c) => c.split(';')[0]).join('; ');
  csrf = decodeURIComponent(
    set
      .find((c) => c.startsWith('css_csrf='))
      ?.split(';')[0]
      ?.slice(9) ?? '',
  );

  // the volunteer's screens and the day's reads
  await read('home: needs your attention', '1', get('/me/attention'));
  await read('my projects', '1', get('/me/projects'));
  await read('my project', '1', get(`/me/projects/${account.projectId}`));
  await read('application form', '1', get(`/projects/${account.projectId}/application-form`));
  await read('my applications', 'page of 5', get('/me/applications?limit=5'));
  await read('my applications', 'page of 25', get('/me/applications?limit=25'));
  await read('dispatches', '1', get(`/me/projects/${account.projectId}/dispatches`));
  await read('stock', '1', get(`/me/projects/${account.projectId}/stock`));
  const full = await read('snapshot', 'from nothing', get('/sync/snapshot'));
  const nextSince = (full.body as { data: { nextSince: string } }).data.nextSince;
  await read(
    'snapshot',
    'from a recent point',
    get(`/sync/snapshot?since=${encodeURIComponent(nextSince)}`),
  );
  const waiting = (
    full.body as {
      data: {
        distribution: {
          projectId: string;
          waiting: { applicationId: string; outcome: string | null }[];
        }[];
      };
    }
  ).data.distribution
    .find((d) => d.projectId === account.projectId)
    ?.waiting.filter((w) => w.outcome !== 'distributed')
    .map((w) => w.applicationId);
  if (!waiting || waiting.length < 13)
    throw new Error(
      `perf:statements: account ${ACCOUNT} has ${waiting?.length ?? 0} rows waiting, 13 are needed`,
    );

  // the lookups
  const known = account.applications[0]!.nid;
  await read(
    'lookup',
    'known family',
    post('/beneficiaries/lookup', { nid: known, projectId: account.projectId }),
  );
  await read(
    'lookup',
    'unknown number',
    post('/beneficiaries/lookup', { nid: freshNid(), projectId: account.projectId }),
  );

  // the rows: one to warm up, then 2 and 10, each row's photo after
  const [warm] = synced(await batch([rowRecord(waiting[0]!)])(), 'the warm-up row');
  await uploadPhoto(warm!, false);
  const two = synced(
    await count('sync batch of rows', '2 rows', batch(waiting.slice(1, 3).map(rowRecord))),
    'two rows',
  );
  synced(
    await count('sync batch of rows', '10 rows', batch(waiting.slice(3, 13).map(rowRecord))),
    'ten rows',
  );
  await uploadPhoto(two[0]!, true);

  // the applications: one to warm up, then 1 and 3 through the batch, and one online
  synced(await batch(applicationRecords(1))(), 'the warm-up application');
  synced(
    await count('sync batch of applications', '1 application', batch(applicationRecords(1))),
    'one application',
  );
  synced(
    await count('sync batch of applications', '3 applications', batch(applicationRecords(3))),
    'three applications',
  );
  const created = await count(
    'application create (online)',
    '1',
    post(`/projects/${account.projectId}/applications`, {
      clientUuid: uuidv7(),
      clientCreatedAt: now(),
      projectId: account.projectId,
      formVersionId: account.formVersionId,
      answers: answers(freshNid()),
    }),
    [201],
  );
  const { data, meta } = created.body as { data: { id: string }; meta: { etag: string } };
  await count(
    'application submit (online)',
    '1',
    post(`/applications/${data.id}/actions/submit`, {}, { 'If-Match': meta.etag }),
  );

  await count('refresh', '1', () =>
    request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf),
  );

  out(`account ${ACCOUNT} of the load data set; one call per line\n`);
  out(`${'request'.padEnd(30)} ${'size'.padEnd(20)} statements  reads     ms  slowest read`);
  for (const r of results)
    out(
      `${r.name.padEnd(30)} ${r.size.padEnd(20)} ${String(r.statements).padStart(10)} ${String(r.reads).padStart(6)} ${String(r.ms).padStart(6)}  ${r.slowest ? `${Math.round(r.slowest.duration)} ms` : '-'}`,
    );
  out('\ngrowth with the size (statements per added unit):');
  const names = [...new Set(results.map((r) => r.name))];
  for (const name of names) {
    const sized = results.filter((r) => r.name === name);
    if (sized.length < 2) continue;
    const [small, large] = sized as [Counted, Counted];
    const units = (s: string) => Number(/\d+/.exec(s)?.[0] ?? 0);
    const added = units(large.size) - units(small.size);
    const grown = large.statements - small.statements;
    const per = added > 0 ? (grown / added).toFixed(1) : String(grown);
    out(
      `  ${name.padEnd(30)} ${small.size} -> ${large.size}: ${grown >= 0 ? '+' : ''}${grown} statements (${per} per unit)${grown > 0 ? '  GROWS' : ''}`,
    );
  }

  if (LIST !== null)
    for (const r of results.filter((x) => x.name.includes(LIST))) {
      out(`
--- ${r.name} (${r.size}): ${r.statements} statements`);
      for (const s of r.all)
        out(
          `${String(Math.round(s.duration)).padStart(5)} ms  ${s.query.replace(/\s+/g, ' ').slice(0, 220)}`,
        );
    }

  for (const r of results.filter((x) => x.slowest && x.ms > EXPLAIN_OVER)) {
    out(
      `\n=== ${r.name} (${r.size}): ${r.ms} ms; slowest read ${Math.round(r.slowest!.duration)} ms`,
    );
    out(r.slowest!.query.replace(/\s+/g, ' ').slice(0, 1500));
    const plan = await prisma.$queryRaw<
      Record<string, string>[]
    >`EXPLAIN (ANALYZE, BUFFERS) ${loggedStatement(
      r.slowest!.query,
      JSON.parse(r.slowest!.params) as unknown[],
    )}`;
    out(plan.map((row) => row['QUERY PLAN']).join('\n'));
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeContainer(container);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
