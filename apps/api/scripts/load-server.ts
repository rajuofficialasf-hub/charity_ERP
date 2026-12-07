// pnpm --filter @css/api load:server [--relaxed] [--pool n] [--photo-jobs n] [--photo-poll s], or
// --stop: the built API and its worker on the load database css_erp_perf_load
// (docs/testing/LOAD_TEST.md, "The load server"), for the k6 scenarios of tests/load/. The settings
// differ from production's only where a developer machine needs it, each listed in SWITCHES: the
// API listens on 127.0.0.1 alone, the refresh cookie goes over plain http, the files go to a fresh
// folder, no virus scanner runs, mail goes to Mailpit and SMS to the log, and the secrets are new
// random values each start. Of the shell's environment only the operating system's own names reach
// the processes. The rate limits are the real ones; --relaxed multiplies them as the E2E run does,
// and says so. --pool, --photo-jobs and --photo-poll set the API's connections and the worker's
// photo pace for a run, their defaults otherwise. Every few seconds the sampler writes what the
// processes and the database use. The run's folder under test-results/load/ keeps the settings
// (names and switches, never a secret), the logs and the samples; the file folder is removed at
// the stop. Ctrl+C stops it; so does --stop from another shell, which needs no signal and so also
// works where a stopped parent leaves its children running (Windows): it ends the processes named
// in test-results/load/server.json that still run as the server started them, and removes the file
// folder. Build first: pnpm --filter @css/shared build && pnpm --filter @css/api build.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parse } from 'dotenv';
import { loadDatabase } from './load-db.js';
import { paceOptions, parseServerState, type ServerState, stillOurs } from './load-process.js';
import { startSampler } from './load-sampler.js';

const root = resolve(import.meta.dirname, '..');
const relaxed = process.argv.includes('--relaxed');
let paces: Record<string, string>;
try {
  paces = paceOptions(process.argv);
} catch (error) {
  console.error(`load:server refused: ${(error as Error).message}.`);
  process.exit(1);
}
const PORT = process.env.LOAD_API_PORT ?? '4200';
const ADDRESS = '127.0.0.1';
/** The free disk the photos of a full run need, with room for their thumbnails and parts. */
const MIN_FREE_GB = 15;
/** The running server's processes and file folder, for --stop and the next start. */
const STATE = resolve(root, '../../test-results/load/server.json');
const STORAGE_PREFIX = 'css-load-storage-';
/** The parts of the shell's environment the processes need: the operating system's own. */
const SYSTEM_NAMES = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'windir',
  'ComSpec',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
  'ProgramData',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'LANG',
  'TZ',
];

function readState(): ServerState | null {
  return existsSync(STATE) ? parseServerState(readFileSync(STATE, 'utf8')) : null;
}

const running = (state: ServerState) => [state.server, state.api, state.worker].filter(stillOurs);

/**
 * Ends the recorded processes that still run as the server started them, removes the file folder
 * and the state file; true when the file named a server.
 */
function clearState(): boolean {
  if (!existsSync(STATE)) return false;
  const state = readState();
  if (state) {
    // the server first, so it does not answer a child's end by stopping twice
    for (const own of running(state)) process.kill(own.pid, 'SIGTERM');
    if (basename(state.storageRoot).startsWith(STORAGE_PREFIX))
      // the ended processes may hold a file a moment longer
      rmSync(state.storageRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
  rmSync(STATE, { force: true });
  return state !== null;
}

if (process.argv.includes('--stop')) {
  console.warn(clearState() ? 'load:server: stopped.' : 'load:server: no load server was running.');
  process.exit(0);
}
const previous = readState();
if (previous && running(previous).length) {
  console.error(
    'load:server refused: a load server is running; stop it with pnpm --filter @css/api load:server --stop.',
  );
  process.exit(1);
}
// a server that ended without its stop: its file folder goes now
clearState();

// DATABASE_URL from apps/api/.env without loading the rest of it, so a developer's own settings
// (an older storage name, an inline job runner) never reach the load server
const dotenvFile = join(root, '.env');
if (!process.env.DATABASE_URL && existsSync(dotenvFile))
  process.env.DATABASE_URL = parse(readFileSync(dotenvFile)).DATABASE_URL;
const { url, database } = loadDatabase('load:server');

for (const built of ['dist/server.js', 'dist/worker.js'])
  if (!existsSync(join(root, built))) {
    console.error(
      `load:server refused: ${built} is missing; build the packages and the API first.`,
    );
    process.exit(1);
  }

const storageParent = process.env.LOAD_STORAGE_DIR ?? tmpdir();
const free = statfsSync(storageParent);
const freeGb = (free.bavail * free.bsize) / 1024 ** 3;
if (freeGb < MIN_FREE_GB) {
  console.error(
    `load:server refused: ${storageParent} has ${freeGb.toFixed(1)} GB free, the photos need ${MIN_FREE_GB} GB (LOAD_STORAGE_DIR names another folder).`,
  );
  process.exit(1);
}
const storageRoot = mkdtempSync(join(storageParent, STORAGE_PREFIX));
const runDir = resolve(
  root,
  '../../test-results/load',
  `${new Date().toISOString().replace(/[:.]/g, '-')}-server`,
);
mkdirSync(runDir, { recursive: true });

const secret = () => randomBytes(36).toString('base64url');
/**
 * The settings of the run, printed and saved: names and values that are never a secret. Where one
 * differs from production, the reason is beside it.
 */
const SWITCHES: Record<string, string> = {
  // production refuses the plain-http cookie, the skipped scanner and a loopback origin below; the
  // runtime difference is the OpenAPI document served without sign-in and unscanned files viewable
  NODE_ENV: 'development',
  PORT,
  // on this machine only, as the accounts share one password
  LISTEN_ADDRESS: ADDRESS,
  TRUST_PROXY: 'loopback',
  // plain http on this machine
  AUTH_COOKIE_SECURE: 'false',
  RATE_LIMITS_RELAXED: relaxed ? 'true' : 'false',
  SESSION_DEVICE_LIMIT_RELAXED: 'false',
  OTP_DUMMY_ENABLED: 'false',
  JOBS_INLINE: 'false',
  STORAGE_DRIVER: 'nas',
  // no scanner on this machine: the scan of each photo is not part of the measurement
  FILE_SCANNER: 'skip',
  // Mailpit of the development services, and SMS to the log
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMS_MODE: 'logging',
  LOG_LEVEL: 'info',
  // the connections and the photo pace a run names; the settings' defaults otherwise
  ...paces,
};
const env: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    SYSTEM_NAMES.filter((name) => process.env[name] !== undefined).map((name) => [
      name,
      process.env[name],
    ]),
  ),
  ...SWITCHES,
  DATABASE_URL: url,
  STORAGE_ROOT: storageRoot,
  CURSOR_SECRET: secret(),
  JWT_SECRET: secret(),
  AUTH_CSRF_SECRET: secret(),
  OTP_SECRET: secret(),
  LOCAL_KEY_SECRET: secret(),
};

const settings = { database, storageParent, ...SWITCHES };
writeFileSync(join(runDir, 'settings.json'), JSON.stringify(settings, null, 2));
console.warn(`load:server: ${JSON.stringify(settings)}`);
if (relaxed) console.warn('load:server: the rate limits are multiplied a hundredfold (--relaxed).');

let stopping = false;
let stopSampler: (() => Promise<void>) | null = null;

/** A child with its log, and a promise that settles once it ended, however it ended. */
function start(name: string, script: string): { child: ChildProcess; ended: Promise<void> } {
  const log = createWriteStream(join(runDir, `${name}.log`));
  log.on('error', (error) => console.error(`load:server: the ${name} log: ${error.message}`));
  const child = spawn(process.execPath, [script], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // both streams into one file: it closes once the child closed both, so a crash's last lines stay
  child.stdout?.pipe(log, { end: false });
  child.stderr?.pipe(log, { end: false });
  const ended = new Promise<void>((done) =>
    child.once('close', () => {
      log.end();
      done();
    }),
  );
  child.once('error', (error) => {
    console.error(`load:server: the ${name} did not start: ${error.message}`);
    void stop(1);
  });
  child.once('exit', (code, signal) => {
    if (stopping) return;
    console.error(`load:server: the ${name} ended (${code ?? signal}); see ${name}.log`);
    void stop(1);
  });
  return { child, ended };
}

const api = start('api', 'dist/server.js');
const worker = start('worker', 'dist/worker.js');
writeFileSync(
  STATE,
  JSON.stringify({
    server: { pid: process.pid, marker: 'load-server.ts' },
    api: { pid: api.child.pid ?? 0, marker: 'dist/server.js' },
    worker: { pid: worker.child.pid ?? 0, marker: 'dist/worker.js' },
    storageRoot,
  } satisfies ServerState),
);

async function stop(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  await stopSampler?.();
  for (const { child } of [api, worker])
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await Promise.all([api.ended, worker.ended]);
  rmSync(storageRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  rmSync(STATE, { force: true });
  console.warn(`load:server: stopped; logs and samples in ${runDir}`);
  process.exit(code);
}

process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

async function ready(): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && !stopping) {
    try {
      const response = await fetch(`http://${ADDRESS}:${PORT}/api/v1/readyz`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 1_000));
  }
  throw new Error('the API did not become ready in 90 s; see api.log in the run folder');
}

ready()
  .then(() => {
    stopSampler = startSampler({
      url,
      database,
      processes: { api: api.child.pid ?? 0, worker: worker.child.pid ?? 0 },
      file: join(runDir, 'samples.jsonl'),
    });
    console.warn(
      `load:server: ready on http://${ADDRESS}:${PORT}; Ctrl+C or load:server --stop stops it.`,
    );
  })
  .catch((error: unknown) => {
    if (stopping) return;
    console.error(`load:server: ${(error as Error).message}`);
    void stop(1);
  });
