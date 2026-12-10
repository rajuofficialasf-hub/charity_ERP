import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prismaClientFor } from '../../src/core/prisma.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { loadLocations } from '../../src/locations/load.js';
import { shippedLocationRows } from '../../src/locations/shipped.js';
import {
  BootstrapRefused,
  bootstrapMainAdmin,
  bootstrapRequest,
  renewMainAdminLink,
} from '../../src/services/admin-bootstrap.js';
import {
  account,
  type AuthHarness,
  authHarness,
  bearer,
  login,
  PASSWORD,
} from './support/auth-app.js';

// The first Main Admin of an empty database (production included): a one-time command makes the
// account with the set-password link printed once, refuses while a Main Admin exists, and is
// audited without an actor; the locations load as part of the migrate step and nothing is deleted.
let h: AuthHarness;
let prisma: PrismaClient;
const api = () => request(h.server());

const input = {
  jobId: 'asf-0001',
  name: 'মোহাম্মদ আব্দুল্লাহ',
  designation: 'সিস্টেম অ্যাডমিন',
  email: 'Owner.Admin@example.org',
};

beforeAll(async () => {
  h = await authHarness();
  prisma = prismaClientFor(h.container.env.DATABASE_URL, { max: 1 });
});
afterAll(async () => {
  await prisma?.$disconnect();
  await h?.close();
});

const tokenOf = (link: string) => new URL(link).hash.slice(1);

describe('the first Main Admin', () => {
  let link = '';
  let userId = '';

  it('is made on a database with no Main Admin, with one link and one audit entry without an actor', async () => {
    expect(await prisma.user.count({ where: { isSystemOwner: true } })).toBe(0);
    const made = await bootstrapMainAdmin(prisma, bootstrapRequest(input), {
      appOrigin: 'https://erp.example.org',
      now: h.clock.now(),
    });
    ({ link, userId } = made);
    expect(link).toMatch(/^https:\/\/erp\.example\.org\/invite#[A-Za-z0-9_-]{43}$/);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { state: true, isSystemOwner: true, email: true, jobId: true, passwordHash: true },
    });
    expect(user).toEqual({
      state: 'pending',
      isSystemOwner: true,
      email: 'owner.admin@example.org',
      jobId: 'ASF-0001',
      passwordHash: null,
    });
    const roles = await prisma.userRole.findMany({ where: { userId }, select: { roleKey: true } });
    expect(roles).toEqual([{ roleKey: 'admin' }]);
    expect(await prisma.accountInvitation.count({ where: { userId, usedAt: null } })).toBe(1);

    const { rows } = await h.db.query<{ actor_user_id: string | null; entity_id: string }>(
      `SELECT actor_user_id, entity_id FROM audit_log WHERE action = 'user.bootstrapped'`,
    );
    expect(rows).toEqual([{ actor_user_id: null, entity_id: userId }]);
  });

  it('sets the password through the link, then signs in and opens the officials', async () => {
    const accepted = await api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: tokenOf(link), password: PASSWORD });
    expect(accepted.status).toBe(204);
    const session = await login(h, 'owner.admin@example.org');
    const officials = await api().get('/api/v1/users').set(bearer(session));
    expect(officials.status).toBe(200);
  });

  it('refuses a second run and changes nothing', async () => {
    const before = await prisma.user.count();
    await expect(
      bootstrapMainAdmin(
        prisma,
        bootstrapRequest({ ...input, jobId: 'asf-0002', email: 'b@example.org' }),
        {
          appOrigin: 'https://erp.example.org',
          now: h.clock.now(),
        },
      ),
    ).rejects.toThrow(new BootstrapRefused('a Main Admin already exists'));
    expect(await prisma.user.count()).toBe(before);
  });

  it('names the account that already holds the email', async () => {
    const other = await authHarness();
    const db = prismaClientFor(other.container.env.DATABASE_URL, { max: 1 });
    try {
      const existing = await account(other.db, { kind: 'staff' });
      await expect(
        bootstrapMainAdmin(db, bootstrapRequest({ ...input, email: existing.email ?? '' }), {
          appOrigin: 'https://erp.example.org',
          now: other.clock.now(),
        }),
      ).rejects.toThrow(new BootstrapRefused('registration.account_exists'));
      expect(await db.user.count({ where: { isSystemOwner: true } })).toBe(0);
    } finally {
      await db.$disconnect();
      await other.close();
    }
  });

  it('refuses a bad email or job ID before any write', () => {
    expect(() => bootstrapRequest({ ...input, email: 'not-an-email' })).toThrow(/email/);
    expect(() => bootstrapRequest({ ...input, jobId: 'ASF 1' })).toThrow(/jobId/);
  });
});

describe('the link of the first Main Admin', () => {
  it('expires as an ordinary invitation does, and is renewed only until the password is set', async () => {
    const other = await authHarness();
    const db = prismaClientFor(other.container.env.DATABASE_URL, { max: 1 });
    try {
      const { link } = await bootstrapMainAdmin(db, bootstrapRequest(input), {
        appOrigin: 'https://erp.example.org',
        now: new Date(other.clock.now().getTime() - 73 * 3_600_000),
      });
      const res = await request(other.server())
        .post('/api/v1/auth/invitations/accept')
        .send({ token: tokenOf(link), password: PASSWORD });
      expect(res.status).toBe(410);

      const renewed = await renewMainAdminLink(db, {
        appOrigin: 'https://erp.example.org',
        now: other.clock.now(),
      });
      const old = await request(other.server())
        .post('/api/v1/auth/invitations/accept')
        .send({ token: tokenOf(link), password: PASSWORD });
      expect(old.status).toBe(410);
      const accepted = await request(other.server())
        .post('/api/v1/auth/invitations/accept')
        .send({ token: tokenOf(renewed.link), password: PASSWORD });
      expect(accepted.status).toBe(204);
      await expect(
        renewMainAdminLink(db, { appOrigin: 'https://erp.example.org', now: other.clock.now() }),
      ).rejects.toThrow(new BootstrapRefused('the Main Admin has already set a password'));
    } finally {
      await db.$disconnect();
      await other.close();
    }
  });
});

describe('the locations in the migrate step', () => {
  it('adds the shipped locations once, switches off a dropped code of its own and deletes nothing', async () => {
    const rows = shippedLocationRows();
    const kept = '00000000-0000-7000-8000-00000000abcd';
    const dropped = '00000000-0000-7000-8000-00000000abce';
    await h.db.query(
      `INSERT INTO locations (id, level, kind, code, name_bn, name_en, active)
       VALUES ($1, 'division', 'division', 'ZZ-TEST', 'পরীক্ষা', 'Test', true),
              ($2, 'division', 'division', 'L-ZZ-DROPPED', 'বাদ', 'Dropped', true)`,
      [kept, dropped],
    );
    const first = await loadLocations(prisma, rows);
    expect(first.inserted).toBeGreaterThan(0);
    expect(first.deactivated).toBe(1);
    const count = await prisma.location.count();
    const second = await loadLocations(prisma, rows);
    expect(second).toMatchObject({ inserted: 0, updated: 0, deactivated: 0 });
    expect(await prisma.location.count()).toBe(count);
    const left = await prisma.location.findMany({
      where: { id: { in: [kept, dropped] } },
      select: { code: true, active: true },
      orderBy: { code: 'asc' },
    });
    expect(left).toEqual([
      { code: 'L-ZZ-DROPPED', active: false },
      { code: 'ZZ-TEST', active: true },
    ]);
  });
});
