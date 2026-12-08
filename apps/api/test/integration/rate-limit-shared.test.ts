import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Options } from 'express-rate-limit';
import { afterFailure, LOCKOUT_RULES, PgUnknownIdLockout } from '../../src/auth/lockout.js';
import { identifierHash } from '../../src/auth/otp.service.js';
import { closeContainer, type Container, createContainer } from '../../src/container.js';
import { PgRateLimitStore } from '../../src/rate-limit/pg-store.js';
import { contractRecorder } from '../support/contract.js';
import { withAppOrigin } from '../support/origin.js';
import {
  type Account,
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  PASSWORD,
} from './support/auth-app.js';

// Several API processes on one database count every rate limit and every lock of a login id
// without an account as one: the counters live in the database, not in each process. The real
// limits run on the database store, as in production.
let h: AuthHarness;
let second: { container: Container; server: Server };
let admin: Account;

/** A second API process: its own container and app on the same database and clock. */
async function secondProcess(first: AuthHarness) {
  const container = createContainer(first.container.env, { overrides: { clock: first.clock } });
  const { app } = createApp(container);
  const server = createServer(withAppOrigin(contractRecorder.wrap(app), container.env.APP_ORIGIN));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { container, server };
}

const signIn = (server: Server, loginId: string, password: string, address: string) =>
  request(server)
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', address)
    .send({
      loginId,
      password,
      device: { name: 'Test device', platform: 'android', appVersion: '1.0.0' },
    });

/** The two processes in turn, so every second request lands on the other one. */
const processes = () => [h.server(), second.server];

beforeAll(async () => {
  h = await authHarness({ realRateLimits: true, sharedRateLimits: true });
  second = await secondProcess(h);
  admin = await account(h.db, { role: 'admin' });
});
afterAll(async () => {
  second.server.closeAllConnections();
  await new Promise((resolve) => second.server.close(resolve));
  await closeContainer(second.container);
  await h.close();
});

/** A database that does not answer, with a cause the response must never show. */
const CAUSE = 'connection terminated: host db.internal:5432';
const failingDb = {
  $queryRaw: async () => {
    throw new Error(CAUSE);
  },
  $executeRaw: async () => {
    throw new Error(CAUSE);
  },
};
const quiet = { warn: () => undefined };

describe('the counters in the table', () => {
  const storeOf = (windowMs: number) => {
    const store = new PgRateLimitStore(
      h.container.prisma,
      (key) => identifierHash(h.container.env, key),
      quiet,
    );
    store.init({ windowMs } as Options);
    return store;
  };
  const hitsOf = async (key: string) =>
    (
      await h.db.query<{ hits: number }>('SELECT hits FROM rate_limit_counters WHERE key = $1', [
        identifierHash(h.container.env, key),
      ])
    ).rows[0]?.hits;

  it('start a new window at 1 once the old one ended, and give nothing back below zero or to an ended window', async () => {
    const store = storeOf(60_000);
    const key = `probe:${randomUUID()}`;
    const hashed = identifierHash(h.container.env, key);
    await h.db.query(
      `INSERT INTO rate_limit_counters (key, hits, reset_at) VALUES ($1, 7, now() - interval '1 second')`,
      [hashed],
    );
    const counted = await store.increment(key);
    expect(counted.totalHits).toBe(1);
    const { rows } = await h.db.query<{ live: boolean }>(
      `SELECT reset_at > now() + interval '55 seconds' AS live FROM rate_limit_counters WHERE key = $1`,
      [hashed],
    );
    expect(rows[0]!.live).toBe(true);
    expect((await store.increment(key)).totalHits).toBe(2);

    for (let i = 0; i < 3; i++) await store.decrement(key);
    expect(await hitsOf(key)).toBe(0);

    await h.db.query(
      `UPDATE rate_limit_counters SET hits = 3, reset_at = now() - interval '1 second' WHERE key = $1`,
      [hashed],
    );
    await store.decrement(key);
    expect(await hitsOf(key)).toBe(3);
  });

  it('end a window on a reset, after which it answers no window and counts again from 1', async () => {
    const store = storeOf(60_000);
    const key = `probe:${randomUUID()}`;
    await store.increment(key);
    await store.increment(key);
    expect((await store.get(key))?.totalHits).toBe(2);
    await store.resetKey(key);
    await expect(store.get(key)).resolves.toBeUndefined();
    expect((await store.increment(key)).totalHits).toBe(1);
  });
});

describe('the rate limits across processes', () => {
  // a window starts at its first request and lasts a minute of the database's clock; the eleven
  // requests take well under that
  it('refuse the 11th sign-in of one login id in a minute, counted over both processes', async () => {
    const loginId = `nobody.${randomUUID().slice(0, 8)}@example.org`;
    for (let i = 0; i < 10; i++) {
      // every try from its own address, so only the window of the login id counts them all
      const res = await signIn(processes()[i % 2]!, loginId, 'wrong pass', `198.51.100.${i + 1}`);
      expect([401, 423], JSON.stringify(res.body)).toContain(res.status);
    }
    const refused = await signIn(second.server, loginId, 'wrong pass', '198.51.100.99');
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('rate_limit.exceeded');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(60);
  });

  it('count one address over both processes, and keep no login id or address in the table', async () => {
    const address = '198.51.100.200';
    for (let i = 0; i < 10; i++) {
      const res = await signIn(
        processes()[i % 2]!,
        `ip${i}.${randomUUID()}@example.org`,
        'x',
        address,
      );
      expect(res.status).not.toBe(429);
    }
    const refused = await signIn(h.server(), `ip.${randomUUID()}@example.org`, 'x', address);
    expect(refused.status).toBe(429);

    const keys = (await h.db.query<{ key: string }>('SELECT key FROM rate_limit_counters')).rows;
    expect(keys.length).toBeGreaterThan(0);
    for (const { key } of keys) {
      expect(key).not.toContain(address);
      expect(key).not.toContain('@');
      expect(key).toMatch(/^[\w-]{43}$/);
    }
  });

  it('give a correct sign-in its address hit back, so a union behind one address signs in over both processes', async () => {
    const address = '198.51.100.210';
    const people: Account[] = [];
    for (let i = 0; i < 12; i++) people.push(await account(h.db));
    for (const [i, person] of people.entries()) {
      const res = await signIn(processes()[i % 2]!, person.loginId, PASSWORD, address);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    // the failures of that address still count: ten wrong passwords, then the address is refused
    for (let i = 0; i < 10; i++) {
      const res = await signIn(processes()[i % 2]!, people[i]!.loginId, 'wrong pass', address);
      expect(res.status).toBe(401);
    }
    const refused = await signIn(h.server(), people[11]!.loginId, PASSWORD, address);
    expect(refused.status).toBe(429);
  });

  it('keep a refused sign-in out of the address count, so phones trying again never hold the window full', async () => {
    await h.db.query('DELETE FROM rate_limit_counters');
    const address = '198.51.100.220';
    for (let i = 0; i < 10; i++) {
      const res = await signIn(
        processes()[i % 2]!,
        `spray${i}.${randomUUID()}@example.org`,
        'x',
        address,
      );
      expect(res.status).toBe(401);
    }
    for (let i = 0; i < 5; i++) {
      const res = await signIn(
        processes()[i % 2]!,
        `again${i}.${randomUUID()}@example.org`,
        'x',
        address,
      );
      expect(res.status).toBe(429);
    }
    // the address windows hold the ten failures only; the five refusals were given back
    const { rows } = await h.db.query<{ hits: number }>(
      'SELECT max(hits)::int AS hits FROM rate_limit_counters',
    );
    expect(rows[0]!.hits).toBe(10);
  });

  it('let an office address past the address windows on the shared store too', async () => {
    const office = '203.0.113.10';
    const asAdmin = await login(h, admin);
    const set = await request(h.server())
      .put('/api/v1/admin/office-addresses')
      .set(bearer(asAdmin))
      .send({ addresses: ['203.0.113.0/24'] });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    for (let i = 0; i < 12; i++) {
      const res = await signIn(h.server(), `office${i}.${randomUUID()}@example.org`, 'x', office);
      expect(res.status).not.toBe(429);
    }
  });
});

describe('the lock of a login id without an account across processes', () => {
  it('locks after 5 failures spread over both processes and answers like a locked account', async () => {
    const ghost = `ghost.${randomUUID().slice(0, 8)}@example.org`;
    const staff = await account(h.db);
    for (let i = 0; i < LOCKOUT_RULES.maxFailures - 1; i++) {
      const res = await signIn(processes()[i % 2]!, ghost, 'x1x1x1x1', `198.51.101.${i + 1}`);
      expect(res.status).toBe(401);
      const known = await signIn(
        processes()[i % 2]!,
        staff.loginId,
        'x1x1x1x1',
        `198.51.102.${i + 1}`,
      );
      expect(known.status).toBe(401);
    }
    const ghostLocked = await signIn(second.server, ghost, 'x1x1x1x1', '198.51.101.9');
    const staffLocked = await signIn(h.server(), staff.loginId, 'x1x1x1x1', '198.51.102.9');
    expect(ghostLocked.status).toBe(423);
    expect(staffLocked.status).toBe(423);
    expect(ghostLocked.body.error.code).toBe(staffLocked.body.error.code);
    expect(ghostLocked.headers['retry-after']).toBe(staffLocked.headers['retry-after']);
    expect(ghostLocked.body.error.message).toBe(staffLocked.body.error.message);

    // the lock is held in the database for both processes, under the keyed hash only
    const key = identifierHash(h.container.env, `email:${ghost}`);
    const row = await h.db.query<{ failed_count: number; locked_until: Date }>(
      'SELECT failed_count, locked_until FROM login_unknown_locks WHERE key = $1',
      [key],
    );
    expect(row.rows).toHaveLength(1);
    const plain = await h.db.query('SELECT 1 FROM login_unknown_locks WHERE key LIKE $1', [
      '%ghost%',
    ]);
    expect(plain.rows).toEqual([]);
    const expected = afterFailure(LOCKOUT_RULES.maxFailures - 1, h.clock.now(), h.clock.now());
    expect(row.rows[0]!.failed_count).toBe(expected.failedCount);
    expect(row.rows[0]!.locked_until).toEqual(expected.lockedUntil);
    // the right password of nobody still meets the lock on either process
    expect((await signIn(h.server(), ghost, PASSWORD, '198.51.101.10')).status).toBe(423);

    // the lock passes on the app's clock, as an account's does
    h.clock.advance(LOCKOUT_RULES.lockMs + 1000);
    expect((await signIn(second.server, ghost, 'x1x1x1x1', '198.51.101.11')).status).toBe(401);
  });
});

describe('a store that does not answer', () => {
  it('refuses a limited request as busy instead of letting it through, and shows no cause', async () => {
    const broken = await authHarness({
      overrides: {
        rateLimitStore: () => new PgRateLimitStore(failingDb as never, (k) => k, quiet),
      },
    });
    try {
      const res = await signIn(broken.server(), 'a@example.org', 'x', '198.51.100.1');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('server.busy');
      expect(JSON.stringify(res.body)).not.toContain('db.internal');
      expect(JSON.stringify(res.body)).not.toContain('terminated');
    } finally {
      await broken.close();
    }
  });

  it('answers a sign-in whose lock cannot be read as busy, neither a wrong password nor a lock', async () => {
    const broken = await authHarness({
      overrides: { unknownIdLockout: new PgUnknownIdLockout(failingDb as never, quiet) },
    });
    try {
      const res = await signIn(broken.server(), 'nobody@example.org', 'x', '198.51.100.2');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('server.busy');
      expect(JSON.stringify(res.body)).not.toContain('db.internal');
    } finally {
      await broken.close();
    }
  });
});
