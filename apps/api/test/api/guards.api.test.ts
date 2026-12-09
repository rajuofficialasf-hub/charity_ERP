import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AuditWriter } from '../../src/audit/audit-writer.js';
import type { Tx } from '../../src/core/prisma.service.js';
import { ApiError } from '../../src/i18n/api-error.js';
import { defineRoute, type RouteDeps } from '../../src/openapi/define-route.js';
import { RATE_LIMITS } from '../../src/rate-limit/rate-limit.js';
import { buildTestApp, type TestApp } from '../support/app.js';

// A transaction stand-in: the audit insert succeeds without a database.
const fakeTx = { auditLog: { create: async () => ({}) } } as unknown as Tx;

const base = {
  tag: 'probe',
  permission: 'public',
  scope: 'none',
  idempotency: 'none' as const,
  responses: { 200: null },
};

// Test probes outside the contract, declared like real routes.
function probes(deps: RouteDeps): Router {
  const router = Router();
  const audit = new AuditWriter();
  // a sign-in that fails only for the password 'wrong', as a real one fails for a wrong password,
  // and answers a server error for the password 'boom'
  defineRoute<{ loginId: string; password?: string }>(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/login',
    operationId: 'probe.login',
    summary: 'login',
    audit: 'none',
    rateLimit: 'login',
    body: z.object({ loginId: z.string(), password: z.string().optional() }),
    handler: ({ body: input }) => {
      if (input.password === 'wrong') throw new ApiError('auth.invalid_credentials', 401);
      if (input.password === 'boom') throw new ApiError('server.internal', 500);
      return { ok: true };
    },
  });
  defineRoute(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/reset',
    operationId: 'probe.reset',
    summary: 'password reset start',
    audit: 'none',
    rateLimit: 'password-reset',
    handler: () => ({ ok: true }),
  });
  defineRoute(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/lookup',
    operationId: 'probe.lookup',
    summary: 'beneficiary lookup',
    audit: 'none',
    rateLimit: 'lookup',
    handler: () => ({ ok: true }),
  });
  defineRoute(router, deps, {
    ...base,
    method: 'get',
    path: '/guard-probe/read',
    operationId: 'probe.read',
    summary: 'read',
    audit: 'none',
    rateLimit: 'default',
    handler: () => ({ ok: true }),
  });
  defineRoute(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/audited',
    operationId: 'probe.audited',
    summary: 'audited',
    audit: 'probe.write',
    rateLimit: 'default',
    handler: async () => {
      await audit.record(fakeTx, { action: 'probe.write', entityType: 'probe' });
      return { ok: true };
    },
  });
  defineRoute<{ note: string }>(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/audited-body',
    operationId: 'probe.auditedBody',
    summary: 'audited with a body',
    audit: 'probe.write',
    rateLimit: 'default',
    body: z.strictObject({ note: z.string() }),
    handler: async ({ body: input }) => {
      await audit.record(fakeTx, { action: 'probe.write', entityType: 'probe' });
      return { note: input.note };
    },
  });
  defineRoute(router, deps, {
    ...base,
    method: 'get',
    path: '/guard-probe/protected',
    operationId: 'probe.protected',
    summary: 'protected',
    permission: 'permission.view',
    scope: 'user',
    audit: 'none',
    rateLimit: 'default',
    handler: () => ({ ok: true }),
  });
  defineRoute(router, deps, {
    ...base,
    method: 'post',
    path: '/guard-probe/forgot-audit',
    operationId: 'probe.forgot',
    summary: 'forgot',
    audit: 'probe.write',
    rateLimit: 'default',
    handler: () => ({ ok: true }),
  });
  return router;
}

describe('rate limits and audit enforcement', () => {
  let t: TestApp;

  beforeAll(() => {
    t = buildTestApp({ routers: [probes] });
  });

  afterAll(async () => {
    await t.close();
  });

  it('allows 10 logins per minute per login id, then answers 429 with Retry-After', async () => {
    for (let i = 1; i <= 10; i++) {
      const res = await request(t.app)
        .post('/api/v1/guard-probe/login')
        .send({ loginId: 'a@example.org' })
        .expect(200);
      expect(res.headers['ratelimit-limit']).toBe('10');
      expect(res.headers['ratelimit-remaining']).toBe(String(10 - i));
    }
    const blocked = await request(t.app)
      .post('/api/v1/guard-probe/login')
      .send({ loginId: 'a@example.org' })
      .expect(429);
    expect(blocked.body.error.code).toBe('rate_limit.exceeded');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // the address counts only failed sign-ins: ten correct ones leave it room for the next person
    await request(t.app)
      .post('/api/v1/guard-probe/login')
      .send({ loginId: 'b@example.org' })
      .expect(200);
  });

  it('lets many people sign in from one address, but refuses one password tried across 10 login ids', async () => {
    const shared = '203.0.113.50';
    // a union's volunteers behind one carrier address, each signing in once
    for (let i = 0; i < 15; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/login')
        .set('X-Forwarded-For', shared)
        .send({ loginId: `volunteer${i}@example.org` })
        .expect(200);
    // a spray from another address: one password against many login ids
    const sprayer = '203.0.113.51';
    for (let i = 0; i < 10; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/login')
        .set('X-Forwarded-For', sprayer)
        .send({ loginId: `victim${i}@example.org`, password: 'wrong' })
        .expect(401);
    const refused = await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', sprayer)
      .send({ loginId: 'victim10@example.org', password: 'wrong' })
      .expect(429);
    expect(refused.body.error.code).toBe('rate_limit.exceeded');
    // a correct password from the spraying address is refused as well until the window ends
    await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', sprayer)
      .send({ loginId: 'victim11@example.org' })
      .expect(429);
    // the shared address still has room
    await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', shared)
      .send({ loginId: 'volunteer99@example.org' })
      .expect(200);
    // a server error is the server's fault, not the address's: twelve leave the address room
    const unlucky = '203.0.113.52';
    for (let i = 0; i < 12; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/login')
        .set('X-Forwarded-For', unlucky)
        .send({ loginId: `unlucky${i}@example.org`, password: 'boom' })
        .expect(500);
    await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', unlucky)
      .send({ loginId: 'unlucky99@example.org' })
      .expect(200);
    expect(
      RATE_LIMITS.login.map((w) => [w.limit, w.ttlMs, w.byIp ?? false, w.failuresOnly ?? false]),
    ).toEqual([
      [10, 60_000, false, false],
      [100, 3_600_000, false, false],
      [10, 60_000, true, true],
      [100, 3_600_000, true, true],
    ]);
  });

  it('allows 60 beneficiary lookups a minute, then answers 429; a day and an address have windows of their own', async () => {
    for (let i = 0; i < 60; i++)
      await request(t.app).post('/api/v1/guard-probe/lookup').send({}).expect(200);
    const blocked = await request(t.app).post('/api/v1/guard-probe/lookup').send({}).expect(429);
    expect(blocked.body.error.code).toBe('rate_limit.exceeded');
    expect(RATE_LIMITS.lookup.map((w) => [w.limit, w.ttlMs, w.byIp ?? false])).toEqual([
      [600, 60_000, true],
      [60, 60_000, false],
      [600, 24 * 3_600_000, false],
    ]);
  });

  it('counts every spelling of one login id in the same window', async () => {
    const spellings = ['01700000009', ' 0170-0000009 ', '+8801700000009', '8801700000009'];
    for (let i = 0; i < 10; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/login')
        // a different address each time, so only the login-id window is shared
        .set('X-Forwarded-For', `203.0.113.${100 + i}`)
        .send({ loginId: spellings[i % spellings.length] })
        .expect(200);
    const blocked = await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', '203.0.113.120')
      .send({ loginId: '০১৭০০০০০০০৯' })
      .expect(429);
    expect(blocked.body.error.code).toBe('rate_limit.exceeded');
  });

  it('counts a login id padded past the key length in the same window as the id itself', async () => {
    const id = '01700000019';
    for (let i = 0; i < 10; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/login')
        .set('X-Forwarded-For', `203.0.113.${130 + i}`)
        // dashes and spaces mixed differently each time, longer than any key is kept
        .send({ loginId: `${'- '.repeat(70 + i)}${id}` })
        .expect(200);
    const blocked = await request(t.app)
      .post('/api/v1/guard-probe/login')
      .set('X-Forwarded-For', '203.0.113.150')
      .send({ loginId: id })
      .expect(429);
    expect(blocked.body.error.code).toBe('rate_limit.exceeded');
  });

  it('limits password-reset starts per address as well as per login id', async () => {
    for (let i = 0; i < 20; i++)
      await request(t.app)
        .post('/api/v1/guard-probe/reset')
        .set('X-Forwarded-For', '203.0.113.77')
        .send({ loginId: `victim${i}@example.org` })
        .expect(200);
    await request(t.app)
      .post('/api/v1/guard-probe/reset')
      .set('X-Forwarded-For', '203.0.113.77')
      .send({ loginId: 'victim99@example.org' })
      .expect(429);
    // another address is not affected
    await request(t.app)
      .post('/api/v1/guard-probe/reset')
      .set('X-Forwarded-For', '203.0.113.78')
      .send({ loginId: 'victim99@example.org' })
      .expect(200);
  });

  it('ignores a spoofed X-Forwarded-For when no proxy is trusted', async () => {
    const direct = buildTestApp({ envOverrides: { TRUST_PROXY: 'false' }, routers: [probes] });
    try {
      for (let i = 1; i <= 10; i++)
        await request(direct.app)
          .post('/api/v1/guard-probe/login')
          .set('X-Forwarded-For', `198.51.100.${i}`)
          .send({ loginId: `u${i}@example.org`, password: 'wrong' })
          .expect(401);
      await request(direct.app)
        .post('/api/v1/guard-probe/login')
        .set('X-Forwarded-For', '198.51.100.99')
        .send({ loginId: 'u99@example.org', password: 'wrong' })
        .expect(429);
    } finally {
      await direct.close();
    }
  });

  it('applies the declared default class', async () => {
    const res = await request(t.app).get('/api/v1/guard-probe/read').expect(200);
    expect(res.headers['ratelimit-limit']).toBe('600');
  });

  it('passes a write that records its audit entry', async () => {
    await request(t.app).post('/api/v1/guard-probe/audited').expect(200);
  });

  it('keeps the request context across a JSON body (audit count and request id)', async () => {
    const res = await request(t.app)
      .post('/api/v1/guard-probe/audited-body')
      .set('X-Request-Id', 'with-body-0001')
      .send({ note: 'x' })
      .expect(200);
    expect(res.body).toEqual({ data: { note: 'x' }, meta: { requestId: 'with-body-0001' } });
  });

  it('answers 401 to an anonymous or forged-token caller on a non-public route', async () => {
    const res = await request(t.app).get('/api/v1/guard-probe/protected').expect(401);
    expect(res.body.error.code).toBe('auth.token_missing');
    const forged = await request(t.app)
      .get('/api/v1/guard-probe/protected')
      .set('Authorization', 'Bearer not-a-token')
      .expect(401);
    expect(forged.body.error.code).toBe('auth.token_missing');
  });

  it('fails a write that declared an audit action but wrote no entry', async () => {
    const res = await request(t.app).post('/api/v1/guard-probe/forgot-audit').expect(500);
    expect(res.body.error.code).toBe('server.internal');
  });

  it('refuses to register a write route without an audit action', () => {
    expect(() =>
      buildTestApp({
        routers: [
          (deps) => {
            const router = Router();
            defineRoute(router, deps, {
              ...base,
              method: 'post',
              path: '/guard-probe/undeclared',
              operationId: 'probe.undeclared',
              summary: 'undeclared',
              rateLimit: 'default',
              handler: () => ({ ok: true }),
            } as never);
            return router;
          },
        ],
      }),
    ).toThrow(/must declare its audit action/);
  });

  it('refuses to register a route without a permission', () => {
    expect(() =>
      buildTestApp({
        routers: [
          (deps) => {
            const router = Router();
            defineRoute(router, deps, {
              ...base,
              permission: '',
              method: 'get',
              path: '/guard-probe/no-permission',
              operationId: 'probe.noPermission',
              summary: 'no permission',
              audit: 'none',
              rateLimit: 'default',
              handler: () => ({ ok: true }),
            });
            return router;
          },
        ],
      }),
    ).toThrow(/must declare its permission/);
  });

  it('refuses to register the same operationId twice', () => {
    expect(() =>
      buildTestApp({
        routers: [
          (deps) => {
            const router = Router();
            for (const path of ['/guard-probe/twice-a', '/guard-probe/twice-b'])
              defineRoute(router, deps, {
                ...base,
                method: 'get',
                path,
                operationId: 'probe.twice',
                summary: 'twice',
                audit: 'none',
                rateLimit: 'default',
                handler: () => ({ ok: true }),
              });
            return router;
          },
        ],
      }),
    ).toThrow(/registered twice/);
  });
});
