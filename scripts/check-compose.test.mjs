// The cases of the compose check, on the real files and on changed copies of them.
// Run with `pnpm infra:check` (node --test).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCaddyHeaders, checkCompose, readHeaders, readInfra } from './check-compose.mjs';

const fresh = () => structuredClone(readInfra());

test('the real compose file and examples pass', () => {
  const { compose, examples } = fresh();
  assert.deepEqual(checkCompose(compose, examples), []);
});

test('a database that publishes 5432 fails', () => {
  const { compose, examples } = fresh();
  compose.services.postgres.ports = ['5432:5432'];
  assert.deepEqual(checkCompose(compose, examples), ['postgres publishes a port']);
});

test('the api and the worker must run in production mode', () => {
  const { compose, examples } = fresh();
  compose.services.api.environment.NODE_ENV = 'development';
  delete compose.services.worker.environment.NODE_ENV;
  assert.deepEqual(checkCompose(compose, examples), [
    'api does not set NODE_ENV=production',
    'worker does not set NODE_ENV=production',
  ]);
});

test('the api reads api.env alone, and that file holds no other login password', () => {
  const { compose, examples } = fresh();
  compose.services.api.env_file = ['/x/api.env', '/x/db.env'];
  const api = examples.find((e) => e.dir === 'example' && e.name === 'api.env');
  api.text += 'POSTGRES_PASSWORD=__POSTGRES_PASSWORD__\n';
  api.text = api.text.replace('css_erp_api:', 'css_erp_migrator:');
  assert.deepEqual(checkCompose(compose, examples), [
    'the api reads api.env, db.env, not api.env alone',
    'example/api.env names POSTGRES_PASSWORD',
    'example/api.env connects as another login than css_erp_api',
  ]);
});

test('the dummy code, the relaxed limits and a seed are refused', () => {
  const { compose, examples } = fresh();
  compose.services.api.environment.OTP_DUMMY_CODE = '123456';
  compose.services.tools.command = ['pnpm', 'db:seed'];
  examples.find((e) => e.name === 'worker.env').text += 'RATE_LIMITS_RELAXED=true\n';
  assert.deepEqual(checkCompose(compose, examples), [
    'api sets OTP_DUMMY_CODE',
    'tools runs a seed or reset',
    'example/worker.env sets RATE_LIMITS_RELAXED',
  ]);
});

test('BACKUP_ALLOW_SAME_FS belongs to the local staging examples only', () => {
  const { compose, examples } = fresh();
  examples.find((e) => e.dir === 'example' && e.name === 'backup.env').text +=
    'BACKUP_ALLOW_SAME_FS=1\n';
  assert.deepEqual(checkCompose(compose, examples), [
    'example/backup.env sets BACKUP_ALLOW_SAME_FS',
  ]);
});

test('a root user, a privileged service or a lost seccomp profile fails', () => {
  const { compose, examples } = fresh();
  compose.services.api.user = 'root';
  compose.services.web.privileged = true;
  compose.services.worker.security_opt = ['seccomp=unconfined'];
  compose.services.extra = {
    image: 'busybox',
    restart: 'unless-stopped',
    healthcheck: { test: ['CMD', 'true'] },
  };
  assert.deepEqual(checkCompose(compose, examples), [
    'api runs as root',
    'worker runs without seccomp',
    'web is privileged',
    'extra names no user other than root',
    'the worker runs without the Chromium seccomp profile',
  ]);
});

test('a long-running service needs a health check and a restart policy', () => {
  const { compose, examples } = fresh();
  delete compose.services.clamav.healthcheck;
  delete compose.services.web.restart;
  assert.deepEqual(checkCompose(compose, examples), [
    'web has no restart policy',
    'clamav has no health check',
  ]);
});

test('an example holding a real secret fails', () => {
  const { compose, examples } = fresh();
  const worker = examples.find((e) => e.dir === 'local-staging-example' && e.name === 'worker.env');
  worker.text = worker.text
    .replace('JWT_SECRET=__JWT_SECRET__', 'JWT_SECRET=written-by-hand')
    .replace('__CSS_WORKER_PASSWORD__@', 'hunter2@');
  assert.deepEqual(checkCompose(compose, examples), [
    'local-staging-example/worker.env holds a database password, not a placeholder',
    'local-staging-example/worker.env holds a value for JWT_SECRET, not a placeholder',
  ]);
});

test('a missing example file and a switched-off health check fail', () => {
  const { compose, examples } = fresh();
  const without = examples.filter((e) => !(e.dir === 'example' && e.name === 'worker.env'));
  compose.services.web.healthcheck = { disable: true };
  assert.deepEqual(checkCompose(compose, without), [
    'web has no health check',
    'example/worker.env is missing',
  ]);
});

test('the NAS mount must not become a folder on the server when the NAS is missing', () => {
  const { compose, examples } = fresh();
  compose.services.api.volumes = ['/mnt/nas:/data/storage'];
  delete compose.services.worker.volumes[1].bind;
  assert.deepEqual(checkCompose(compose, examples), [
    "api would create /data/storage on the server's disk when it is not mounted",
    "worker would create /data/backup-status on the server's disk when it is not mounted",
  ]);
});

test("the Caddyfile sends the web app's two policies", async () => {
  const { caddyfile, expected } = await readHeaders();
  assert.deepEqual(checkCaddyHeaders(caddyfile, expected), []);
});

test('a Caddyfile whose policy differs, or that sends none, fails', async () => {
  const { caddyfile, expected } = await readHeaders();
  const looser = caddyfile.replace("default-src 'self';", "default-src 'self' https:;");
  assert.deepEqual(checkCaddyHeaders(looser, expected), [
    "the Caddyfile's Content-Security-Policy differs from apps/web/security-headers.mjs",
  ]);
  const noPolicy = caddyfile.replace(/^\s*Content-Security-Policy .*$/m, '');
  assert.deepEqual(checkCaddyHeaders(noPolicy, expected), [
    'the Caddyfile sends no Content-Security-Policy',
  ]);
  const without = caddyfile.replace(/^\s*Permissions-Policy .*$/m, '');
  assert.deepEqual(checkCaddyHeaders(without, expected), [
    'the Caddyfile sends no Permissions-Policy',
  ]);
});
