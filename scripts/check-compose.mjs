// Checks the production compose file, the environment examples (docs/ops/DEPLOYMENT.md,
// section 5) and the Caddyfile's two policies. Run by `pnpm infra:check`, which then runs its own
// cases in check-compose.test.mjs.
// 1. PostgreSQL publishes no port; no service is privileged or runs without seccomp.
// 2. The API and the worker run with NODE_ENV=production; the worker keeps the Chromium profile.
// 3. The API reads only api.env, and that file names no superuser, migrator or worker password.
// 4. No service sets the dummy OTP, the relaxed limits or a seed command.
// 5. BACKUP_ALLOW_SAME_FS appears only in the local-staging examples.
// 6. Every service runs as a user other than root, or is PostgreSQL, ClamAV or Mailpit, whose
//    images drop their privileges themselves (the app images' users are checked by image-check.sh).
// 7. Every long-running service has a health check and a restart policy.
// 8. The examples hold placeholders, never a secret.
// 9. The NAS and the backup status folder are never created on the server's own disk when they
//    are not mounted.
// 10. The Caddyfile sends the web app's content security policy and permissions policy, equal to
//    apps/web/security-headers.mjs, which the E2E run is served under.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
export const COMPOSE_PATH = join(ROOT, 'infra', 'docker-compose.prod.yml');
const CADDYFILE_PATH = join(ROOT, 'infra', 'caddy', 'Caddyfile');
const WEB_HEADERS_PATH = join(ROOT, 'apps', 'web', 'security-headers.mjs');
const EXAMPLE_NAMES = ['example', 'local-staging-example'];
export const EXAMPLE_DIRS = EXAMPLE_NAMES.map((name) => join(ROOT, 'infra', 'env', name));
/** One settings file per process, and the compose file's own values. */
const REQUIRED_EXAMPLES = [
  'api.env',
  'worker.env',
  'tools.env',
  'db.env',
  'backup.env',
  'compose.env',
];

/** Images that start as root and drop to their own user, as their publishers document. */
const SELF_DROPPING = new Set(['postgres', 'clamav', 'mailpit']);
const FORBIDDEN_SETTINGS = [
  'OTP_DUMMY_ENABLED',
  'OTP_DUMMY_CODE',
  'RATE_LIMITS_RELAXED',
  'SESSION_DEVICE_LIMIT_RELAXED',
];
const API_FORBIDDEN = ['POSTGRES_PASSWORD', 'CSS_MIGRATOR_PASSWORD', 'CSS_WORKER_PASSWORD'];
const SECRET_NAME = /(PASSWORD|SECRET|_KEY|TOKEN)/;
const PLACEHOLDER = /^(__[A-Z0-9_]+__|<[^>]*>|)$/;

/** Parses an env file into [name, value] pairs, comments and blank lines left out. */
export function parseEnv(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trimStart().startsWith('#'))
    .map((line) => {
      const at = line.indexOf('=');
      return at < 0 ? [line.trim(), ''] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    });
}

function environmentOf(service) {
  const env = service.environment ?? {};
  if (Array.isArray(env))
    return Object.fromEntries(env.map((item) => [item.split('=')[0], item.split('=')[1] ?? '']));
  return env;
}

function envFilesOf(service) {
  const files = service.env_file ?? [];
  return (Array.isArray(files) ? files : [files]).map((file) =>
    basename(typeof file === 'string' ? file : file.path),
  );
}

function commandOf(service) {
  const command = service.command ?? service.entrypoint ?? '';
  return Array.isArray(command) ? command.join(' ') : String(command);
}

/**
 * The problems of a compose document and its example env files.
 * @param {object} compose the parsed compose file
 * @param {Array<{dir: string, name: string, text: string}>} examples every example env file
 * @returns {string[]}
 */
export function checkCompose(compose, examples) {
  const problems = [];
  const services = compose?.services ?? {};
  const fileText = (dir, name) => examples.find((e) => e.dir === dir && e.name === name)?.text;

  for (const required of ['postgres', 'api', 'worker', 'web'])
    if (!services[required]) problems.push(`the service ${required} is missing`);

  if (services.postgres?.ports?.length) problems.push('postgres publishes a port');

  for (const [name, service] of Object.entries(services)) {
    if (service.privileged) problems.push(`${name} is privileged`);
    for (const option of service.security_opt ?? [])
      if (/seccomp[=:]unconfined/.test(option)) problems.push(`${name} runs without seccomp`);

    const env = environmentOf(service);
    for (const setting of FORBIDDEN_SETTINGS)
      if (setting in env) problems.push(`${name} sets ${setting}`);
    if (/\bseed\b|db:reset/.test(commandOf(service))) problems.push(`${name} runs a seed or reset`);

    const user = service.user === undefined ? undefined : String(service.user);
    const ownImage = /^css-erp-/.test(String(service.image ?? ''));
    if (user === 'root' || user === '0' || user?.startsWith('0:'))
      problems.push(`${name} runs as root`);
    else if (user === undefined && !ownImage && !SELF_DROPPING.has(name))
      problems.push(`${name} names no user other than root`);

    const oneShot = service.restart === 'no' || (service.profiles ?? []).includes('tools');
    if (!oneShot) {
      if (!['unless-stopped', 'always'].includes(service.restart))
        problems.push(`${name} has no restart policy`);
      if (!service.healthcheck || service.healthcheck.disable)
        problems.push(`${name} has no health check`);
    }
  }

  for (const name of ['api', 'worker']) {
    const service = services[name];
    if (service && environmentOf(service).NODE_ENV !== 'production')
      problems.push(`${name} does not set NODE_ENV=production`);
  }
  if (
    services.worker &&
    !(services.worker.security_opt ?? []).some((o) => /chromium\.json$/.test(o))
  )
    problems.push('the worker runs without the Chromium seccomp profile');
  for (const name of ['api', 'worker'])
    for (const volume of services[name]?.volumes ?? []) {
      const target = typeof volume === 'string' ? volume.split(':')[1] : volume.target;
      if (!['/data/storage', '/data/backup-status'].includes(target)) continue;
      if (typeof volume === 'string' || volume.bind?.create_host_path !== false)
        problems.push(`${name} would create ${target} on the server's disk when it is not mounted`);
    }

  if (services.api) {
    const files = envFilesOf(services.api);
    if (files.length !== 1 || files[0] !== 'api.env')
      problems.push(`the api reads ${files.join(', ') || 'no env file'}, not api.env alone`);
  }

  for (const { dir, name, text } of examples) {
    const where = `${dir}/${name}`;
    const pairs = parseEnv(text);
    for (const [key, value] of pairs) {
      if (FORBIDDEN_SETTINGS.includes(key)) problems.push(`${where} sets ${key}`);
      if (key === 'BACKUP_ALLOW_SAME_FS' && dir !== 'local-staging-example')
        problems.push(`${where} sets BACKUP_ALLOW_SAME_FS`);
      if (SECRET_NAME.test(key) && !PLACEHOLDER.test(value))
        problems.push(`${where} holds a value for ${key}, not a placeholder`);
      if (key === 'DATABASE_URL') {
        const password = /^[a-z]+:\/\/[^:/]+:([^@]*)@/.exec(value)?.[1] ?? '';
        if (!PLACEHOLDER.test(password))
          problems.push(`${where} holds a database password, not a placeholder`);
      }
    }
    if (name === 'api.env') {
      for (const key of API_FORBIDDEN)
        if (pairs.some(([k]) => k === key)) problems.push(`${where} names ${key}`);
      const url = pairs.find(([k]) => k === 'DATABASE_URL')?.[1] ?? '';
      if (!/^postgresql:\/\/css_erp_api:/.test(url))
        problems.push(`${where} connects as another login than css_erp_api`);
    }
  }
  for (const dir of EXAMPLE_NAMES)
    for (const name of REQUIRED_EXAMPLES)
      if (fileText(dir, name) === undefined) problems.push(`${dir}/${name} is missing`);

  return problems;
}

/**
 * The Caddyfile's content security policy and permissions policy against the web app's own values
 * (apps/web/security-headers.mjs), which `vite preview` sends to the E2E run: a deployment must
 * serve the policy every journey was tested under.
 */
export function checkCaddyHeaders(caddyfile, expected) {
  const problems = [];
  const sent = (name) => caddyfile.match(new RegExp(`^\\s*${name}\\s+"([^"]*)"`, 'm'))?.[1];
  for (const [name, value] of [
    ['Content-Security-Policy', expected.contentSecurityPolicy],
    ['Permissions-Policy', expected.permissionsPolicy],
  ]) {
    const actual = sent(name);
    if (actual === undefined) problems.push(`the Caddyfile sends no ${name}`);
    else if (actual !== value)
      problems.push(`the Caddyfile's ${name} differs from apps/web/security-headers.mjs`);
  }
  return problems;
}

/** Reads the Caddyfile and the web app's two policies. */
export async function readHeaders() {
  const { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } = await import(
    pathToFileURL(WEB_HEADERS_PATH).href
  );
  return {
    caddyfile: readFileSync(CADDYFILE_PATH, 'utf8'),
    expected: {
      contentSecurityPolicy: CONTENT_SECURITY_POLICY,
      permissionsPolicy: PERMISSIONS_POLICY,
    },
  };
}

/** Reads the real compose file and every example env file. */
export function readInfra() {
  const compose = yaml.load(readFileSync(COMPOSE_PATH, 'utf8'));
  const examples = EXAMPLE_DIRS.flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith('.env'))
      .map((name) => ({ dir: basename(dir), name, text: readFileSync(join(dir, name), 'utf8') })),
  );
  return { compose, examples };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { compose, examples } = readInfra();
  const { caddyfile, expected } = await readHeaders();
  const problems = [...checkCompose(compose, examples), ...checkCaddyHeaders(caddyfile, expected)];
  for (const problem of problems) console.error(`check-compose: ${problem}`);
  if (problems.length) process.exit(1);
  process.stdout.write(
    `check-compose: ${Object.keys(compose.services).length} services, ${examples.length} example files and the Caddyfile's policies ok
`,
  );
}
