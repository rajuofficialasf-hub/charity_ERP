import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { prismaClientFor, type PrismaService } from '../../src/core/prisma.service.js';
import { ExportSweep } from '../../src/jobs/export-sweep.js';
import { JOBS_SCHEMA } from '../../src/jobs/queues.js';
import { LocalKeyCleanup } from '../../src/jobs/local-key-cleanup.js';
import { RateLimitSweep } from '../../src/jobs/rate-limit-sweep.js';
import { RegistrationCleanup } from '../../src/jobs/registration-cleanup.js';
import { UploadSweep } from '../../src/jobs/upload-sweep.js';
import type { StorageDriver } from '../../src/storage/types.js';
import { cloneTemplate } from './support/db.js';

// The database logins of the deployment (DATABASE_SCHEMA, "Database roles and privileges"): the
// migrations, the API and the worker each connect as their own login, and every cleanup job works
// under the worker's login while the API's login cannot run those deletions.
const repo = join(import.meta.dirname, '../../../..');
const rolesScript = readFileSync(join(repo, 'apps/api/prisma/sql/roles.sql'), 'utf8');
const loginsTemplate = readFileSync(join(repo, 'infra/db/logins.sql'), 'utf8');

const suffix = randomBytes(4).toString('hex');
const logins = {
  migrator: `css_t_migrator_${suffix}`,
  api: `css_t_api_${suffix}`,
  worker: `css_t_worker_${suffix}`,
};
const passwords = {
  migrator: randomBytes(18).toString('base64url'),
  api: randomBytes(18).toString('base64url'),
  worker: randomBytes(18).toString('base64url'),
};

/** The logins script with this run's names and passwords, as the deployment's script fills it. */
function loginsSql(): string {
  return loginsTemplate
    .replaceAll('__MIGRATOR__', logins.migrator)
    .replaceAll('__API__', logins.api)
    .replaceAll('__WORKER__', logins.worker)
    .replaceAll('__MIGRATOR_PASSWORD__', passwords.migrator)
    .replaceAll('__API_PASSWORD__', passwords.api)
    .replaceAll('__WORKER_PASSWORD__', passwords.worker);
}

let db: Client;
let drop: () => Promise<void>;
let urlAs: (who: keyof typeof logins) => string;
let api: PrismaClient;
let worker: PrismaClient;

/** Never called: the jobs reach storage only for rows this test does not make. */
const noStorage = new Proxy({} as StorageDriver, {
  get: () => () => Promise.reject(new Error('storage is not part of this test')),
});
const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
const clock = { now: () => new Date() };

beforeAll(async () => {
  const clone = await cloneTemplate(inject('templateDb'));
  ({ client: db, drop } = clone);
  urlAs = (who) => {
    const url = new URL(clone.url);
    url.username = logins[who];
    url.password = passwords[who];
    return url.toString();
  };
  await db.query(loginsSql());
  await db.query(rolesScript);
  api = prismaClientFor(urlAs('api'), { max: 1 });
  worker = prismaClientFor(urlAs('worker'), { max: 1 });
});

afterAll(async () => {
  await api?.$disconnect();
  await worker?.$disconnect();
  // the logins are cluster-wide and own nothing, so they go before the clone that held their work
  for (const login of Object.values(logins)) await db?.query(`DROP ROLE IF EXISTS ${login}`);
  await drop?.();
});

const denied = /permission denied/;

describe('the worker login', () => {
  it('deletes the ended rate-limit windows and locks', async () => {
    await db.query(
      `INSERT INTO rate_limit_counters (key, hits, reset_at) VALUES ('ended', 3, now() - interval '1 minute'),
         ('open', 1, now() + interval '1 hour')`,
    );
    await db.query(
      `INSERT INTO login_unknown_locks (key, failed_count, locked_until, updated_at)
       VALUES ('ended', 5, now() - interval '1 day', now() - interval '1 day')`,
    );
    const prisma = worker as unknown as PrismaService;
    await expect(new RateLimitSweep(prisma, clock, logger).run()).resolves.toEqual({
      counters: 1,
      locks: 1,
    });
    const { rows } = await db.query<{ key: string }>('SELECT key FROM rate_limit_counters');
    expect(rows.map((r) => r.key)).toEqual(['open']);
  });

  it('runs the other cleanup jobs, which find nothing to remove here', async () => {
    const prisma = worker as unknown as PrismaService;
    await expect(
      new RegistrationCleanup(prisma, noStorage, logger as never).run(),
    ).resolves.toEqual({ files: 0 });
    await expect(new UploadSweep(prisma, noStorage, logger as never).run()).resolves.toEqual({
      sessions: 0,
      publicPhotos: 0,
    });
    await expect(new LocalKeyCleanup(prisma, clock, logger as never).run()).resolves.toEqual({
      sessions: 0,
    });
    await expect(new ExportSweep(prisma, noStorage, clock, logger).run()).resolves.toEqual({
      timedOut: 0,
      expired: 0,
    });
  });

  it('sends and takes a job from the queue', async () => {
    const boss = new PgBoss({
      connectionString: urlAs('worker'),
      schema: JOBS_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: false,
      schedule: false,
    });
    boss.on('error', () => undefined);
    await boss.start();
    try {
      const id = await boss.send('maintenance', { check: 'logins' });
      expect(id).toBeTruthy();
      const [job] = await boss.fetch('maintenance');
      expect(job?.id).toBe(id);
      await boss.complete('maintenance', job!.id);
    } finally {
      await boss.stop({ graceful: false });
    }
  });

  it('keeps the queue tidy and runs its schedules as the worker does', async () => {
    const boss = new PgBoss({
      connectionString: urlAs('worker'),
      schema: JOBS_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: true,
      schedule: true,
    });
    const errors: unknown[] = [];
    boss.on('error', (error) => errors.push(error));
    await boss.start();
    try {
      await boss.schedule('maintenance', '0 4 * * *', { check: 'logins' }, { tz: 'Asia/Dhaka' });
      await boss.supervise();
      await boss.unschedule('maintenance');
    } finally {
      await boss.stop({ graceful: false });
    }
    expect(errors).toEqual([]);
  });
});

describe('the API login', () => {
  it('cannot run the cleanup jobs’ deletions', async () => {
    await expect(api.$executeRaw`DELETE FROM rate_limit_counters`).rejects.toThrow(denied);
    await expect(api.$executeRaw`DELETE FROM login_unknown_locks`).rejects.toThrow(denied);
    await expect(api.$executeRaw`DELETE FROM upload_sessions`).rejects.toThrow(denied);
    await expect(api.$queryRaw`SELECT * FROM purge_expired_upload_sessions(1)`).rejects.toThrow(
      denied,
    );
    await expect(api.$queryRaw`SELECT * FROM purge_expired_registration_drafts(1)`).rejects.toThrow(
      denied,
    );
  });

  it('rewrites the working copies it replaces as a whole, and deletes no other business row', async () => {
    await expect(api.$executeRaw`DELETE FROM project_quotas WHERE false`).resolves.toBe(0);
    await expect(api.$executeRaw`DELETE FROM application_answers WHERE false`).resolves.toBe(0);
    await expect(api.$executeRaw`DELETE FROM applications WHERE false`).rejects.toThrow(denied);
    await expect(api.$executeRaw`DELETE FROM beneficiaries WHERE false`).rejects.toThrow(denied);
  });

  it('writes the audit log but never changes it', async () => {
    const can = async (privilege: string) =>
      (
        await db.query<{ ok: boolean }>(`SELECT has_table_privilege($1, 'audit_log', $2) AS ok`, [
          logins.api,
          privilege,
        ])
      ).rows[0]!.ok;
    expect(await can('INSERT')).toBe(true);
    expect(await can('UPDATE')).toBe(false);
    expect(await can('DELETE')).toBe(false);
  });

  it('sends a job to the queue', async () => {
    const boss = new PgBoss({
      connectionString: urlAs('api'),
      schema: JOBS_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: false,
      schedule: false,
    });
    boss.on('error', () => undefined);
    await boss.start();
    try {
      const id = await boss.send('maintenance', { check: 'api login' });
      const { rows } = await db.query<{ name: string }>(
        `SELECT name FROM ${JOBS_SCHEMA}.job WHERE id = $1`,
        [id],
      );
      expect(rows).toEqual([{ name: 'maintenance' }]);
    } finally {
      await boss.stop({ graceful: false });
    }
  });
});

describe('the logins together', () => {
  it('lets only the migrations create tables and schemas', async () => {
    const row = async (sql: string, login: string) =>
      (await db.query<{ ok: boolean }>(sql, [login])).rows[0]!.ok;
    const createsTables = `SELECT has_schema_privilege($1, 'public', 'CREATE') AS ok`;
    const createsSchemas = `SELECT has_database_privilege($1, current_database(), 'CREATE') AS ok`;
    expect(await row(createsTables, logins.migrator)).toBe(true);
    expect(await row(createsSchemas, logins.migrator)).toBe(true);
    for (const login of [logins.api, logins.worker]) {
      expect(await row(createsTables, login), login).toBe(false);
      expect(await row(createsSchemas, login), login).toBe(false);
    }
    await expect(api.$executeRaw`CREATE TABLE login_probe (id int)`).rejects.toThrow(denied);
    await expect(worker.$executeRaw`CREATE TABLE login_probe (id int)`).rejects.toThrow(denied);
  });

  it('keeps each login out of the others’ roles, and none is a superuser', async () => {
    const { rows } = await db.query<{ login: string; role: string }>(
      `SELECT m.rolname AS login, r.rolname AS role FROM pg_auth_members a
       JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m ON m.oid = a.member
       WHERE m.rolname = ANY($1) ORDER BY 1, 2`,
      [Object.values(logins)],
    );
    expect(rows.map((r) => `${r.login}:${r.role}`)).toEqual(
      [
        `${logins.api}:css_app`,
        `${logins.migrator}:css_migrate`,
        `${logins.worker}:css_app`,
        `${logins.worker}:css_jobs_cleanup`,
      ].sort(),
    );
    const { rows: flags } = await db.query<{ super: boolean; createrole: boolean }>(
      `SELECT bool_or(rolsuper) AS super, bool_or(rolcreaterole OR rolcreatedb) AS createrole
       FROM pg_roles WHERE rolname = ANY($1)`,
      [Object.values(logins)],
    );
    expect(flags[0]).toEqual({ super: false, createrole: false });
  });

  it('applies again without change', async () => {
    await db.query(loginsSql());
    await db.query(rolesScript);
    await expect(api.$executeRaw`DELETE FROM rate_limit_counters`).rejects.toThrow(denied);
  });
});
