// pnpm --filter @css/api load:server [--relaxed | --stop]: the built API and its worker on the load database
// css_erp_perf_load (docs/testing/LOAD_TEST.md, "The load server"), for the k6 scenarios of
// tests/load/. The settings are production's except what a developer machine needs: the API
// listens on 127.0.0.1 alone, the refresh cookie goes over plain http, the files go to a fresh
// folder, and the secrets are new random values each start. The rate limits are the real ones;
// --relaxed multiplies them as the E2E run does, and says so. Every few seconds the sampler writes
// what the processes and the database use. The run's folder under test-results/load/ keeps the
// settings (names and switches, never a secret), the logs and the samples; the file folder is
// removed at the stop. Ctrl+C stops it; so does --stop from another shell, which needs no signal and
// so also works where a stopped parent leaves its children running (Windows): it ends the server
// and both processes named in test-results/load/server.json and removes the file folder.
// Build first: pnpm --filter @css/shared build && pnpm --filter @css/api build.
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
import { startSampler } from './load-sampler.js';

const root = resolve(import.meta.dirname, '..');
const relaxed = process.argv.includes('--relaxed');
/** The running server's processes and file folder, for --stop and the next start. */
const STATE = resolve(root, '../../test-results/load/server.json');
const STORAGE_PREFIX = 'css-load-storage-';

interface ServerState {
  pid: number;
  api: number;
  worker: number;
  storageRoot: string;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Ends what the state file names and removes its file folder; true when it named anything. */
function clearState(): boolean {
  if (!existsSync(STATE)) return false;
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as ServerState;
  // the server first, so it does not answer a child's end by stopping twice
  for (const pid of [state.pid, state.api, state.worker])
    if (alive(pid)) process.kill(pid, 'SIGTERM');
  if (basename(state.storageRoot).startsWith(STORAGE_PREFIX))
    // the ended processes may hold a file a moment longer
    rmSync(state.storageRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  rmSync(STATE, { force: true });
  return true;
}

if (process.argv.includes('--stop')) {
  console.warn(clearState() ? 'load:server: stopped.' : 'load:server: no load server was running.');
  process.exit(0);
}
if (existsSync(STATE)) {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as ServerState;
  if ([state.pid, state.api, state.worker].some(alive)) {
    console.error(
      'load:server refused: a load server is running; stop it with pnpm --filter @css/api load:server --stop.',
    );
    process.exit(1);
  }
  // a server that ended without its stop: its file folder goes now
  clearState();
}
const PORT = process.env.LOAD_API_PORT ?? '4200';
const ADDRESS = '127.0.0.1';
/** The free disk the photos of a full run need, with room for their thumbnails and parts. */
const MIN_FREE_GB = 15;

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
/** The switches of the run, printed and saved: names and values that are never a secret. */
const switches: Record<string, string> = {
  NODE_ENV: 'development',
  PORT,
  LISTEN_ADDRESS: ADDRESS,
  TRUST_PROXY: 'loopback',
  AUTH_COOKIE_SECURE: 'false',
  RATE_LIMITS_RELAXED: relaxed ? 'true' : 'false',
  SESSION_DEVICE_LIMIT_RELAXED: 'false',
  OTP_DUMMY_ENABLED: 'false',
  JOBS_INLINE: 'false',
  STORAGE_DRIVER: 'nas',
  FILE_SCANNER: 'skip',
  LOG_LEVEL: 'info',
};
const env: NodeJS.ProcessEnv = {
  ...process.env,
  ...switches,
  DATABASE_URL: url,
  STORAGE_ROOT: storageRoot,
  CURSOR_SECRET: secret(),
  JWT_SECRET: secret(),
  AUTH_CSRF_SECRET: secret(),
  OTP_SECRET: secret(),
  LOCAL_KEY_SECRET: secret(),
};
// the load folder's own names are not the API's settings
delete env.LOAD_PASSWORD;
delete env.LOAD_DATABASE_URL;

const settings = { database, storageParent, ...switches };
writeFileSync(join(runDir, 'settings.json'), JSON.stringify(settings, null, 2));
console.warn(`load:server: ${JSON.stringify(settings)}`);
if (relaxed) console.warn('load:server: the rate limits are multiplied a hundredfold (--relaxed).');

function start(name: string, script: string): ChildProcess {
  const log = createWriteStream(join(runDir, `${name}.log`));
  const child = spawn(process.execPath, [script], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  return child;
}

async function ready(): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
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

const api = start('api', 'dist/server.js');
const worker = start('worker', 'dist/worker.js');
writeFileSync(
  STATE,
  JSON.stringify({
    pid: process.pid,
    api: api.pid!,
    worker: worker.pid!,
    storageRoot,
  } satisfies ServerState),
);
let stopSampler: (() => Promise<void>) | null = null;
let stopping = false;

async function stop(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  await stopSampler?.();
  for (const child of [api, worker]) if (child.exitCode === null) child.kill('SIGTERM');
  await Promise.all(
    [api, worker].map(
      (child) =>
        new Promise<void>((done) =>
          child.exitCode === null ? child.on('exit', () => done()) : done(),
        ),
    ),
  );
  rmSync(storageRoot, { recursive: true, force: true });
  rmSync(STATE, { force: true });
  console.warn(`load:server: stopped; logs and samples in ${runDir}`);
  process.exit(code);
}

for (const [name, child] of [
  ['api', api],
  ['worker', worker],
] as const)
  child.on('exit', (code) => {
    if (stopping) return;
    console.error(`load:server: the ${name} ended (${code ?? 'signal'}); see ${name}.log`);
    void stop(1);
  });
process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

ready()
  .then(() => {
    stopSampler = startSampler({
      url,
      database,
      processes: { api: api.pid!, worker: worker.pid! },
      file: join(runDir, 'samples.jsonl'),
    });
    console.warn(
      `load:server: ready on http://${ADDRESS}:${PORT}; Ctrl+C or load:server --stop stops it.`,
    );
  })
  .catch((error: unknown) => {
    console.error(`load:server: ${(error as Error).message}`);
    void stop(1);
  });
