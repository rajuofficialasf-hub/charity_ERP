import { describe, expect, it, vi } from 'vitest';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { PrismaService } from '../core/prisma.service.js';
import type { AccountEvents } from '../notifications/account-events.js';
import { SessionService } from './session.service.js';
import type { TokenService } from './token.service.js';

// The rotation of a refresh token seen by another API process: its cached facts are read again
// for a token of a newer rotation, and the rotation is confirmed only by that rotation's token.
const T0 = Date.UTC(2027, 0, 1, 6, 0, 0);

function sessionRow(rotatedAt: Date | null, rotationConfirmed: boolean) {
  return {
    id: 'session-1',
    userId: 'user-1',
    revokedAt: null,
    expiresAt: new Date(T0 + 86_400_000),
    lastSeenAt: new Date(T0),
    rotatedAt,
    rotationConfirmed,
    user: {
      kind: 'volunteer',
      state: 'active',
      permissionVersion: 1,
      passwordChangeRequired: false,
      isSystemOwner: false,
      userRolesUser: [],
    },
  };
}

function processWith(row: { current: ReturnType<typeof sessionRow> }) {
  const findUnique = vi.fn(async () => row.current);
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const prisma = { deviceSession: { findUnique, updateMany } } as unknown as PrismaService;
  const clock = { now: () => new Date(T0 + 1_000) };
  const sessions = new SessionService(
    prisma,
    {} as TokenService,
    {} as AuditWriter,
    clock,
    {} as AccountEvents,
    5,
    ['s'.repeat(32)],
  );
  return { sessions, findUnique, updateMany };
}

describe('SessionService facts across processes', () => {
  it('reads the facts again for a token of a newer rotation, and only then', async () => {
    const row = { current: sessionRow(null, true) };
    const other = processWith(row);
    await other.sessions.facts('session-1');
    // another process rotates the token
    const rotation = T0 + 500;
    row.current = sessionRow(new Date(rotation), false);
    const facts = await other.sessions.facts('session-1', rotation);
    expect(other.findUnique).toHaveBeenCalledTimes(2);
    expect(facts).toMatchObject({ rotatedAt: rotation, rotationConfirmed: false });
    // the same rotation, or an older token, uses the cache
    await other.sessions.facts('session-1', rotation);
    await other.sessions.facts('session-1');
    expect(other.findUnique).toHaveBeenCalledTimes(2);
  });

  it('confirms the rotation only with its own token, and keeps trying after a failed write', async () => {
    const rotation = T0 + 500;
    const row = { current: sessionRow(new Date(rotation), false) };
    const other = processWith(row);
    await other.sessions.facts('session-1', rotation);
    await other.sessions.confirmRotation('session-1', rotation - 1);
    expect(other.updateMany).not.toHaveBeenCalled();

    other.updateMany.mockRejectedValueOnce(new Error('database down'));
    await expect(other.sessions.confirmRotation('session-1', rotation)).rejects.toThrow();
    await other.sessions.confirmRotation('session-1', rotation);
    expect(other.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'session-1', rotatedAt: new Date(rotation), rotationConfirmed: false },
      data: { rotationConfirmed: true },
    });
    expect(await other.sessions.facts('session-1')).toMatchObject({ rotationConfirmed: true });
    await other.sessions.confirmRotation('session-1', rotation);
    expect(other.updateMany).toHaveBeenCalledTimes(2);
  });
});
