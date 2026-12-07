import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { type EngineApplication, GuardContext, GUARDS } from './guards.js';

/** A database with one handed-over row of an application that announced one photo. */
function database(photosOnServer: number) {
  const findMany = vi.fn(async () => [
    { activityId: 'row', groupActivityId: null, photoCount: 1, activity: { projectId: 'p' } },
  ]);
  const db = {
    distribution: { findMany },
    projectComponent: { findUnique: vi.fn(async () => null) },
    $queryRaw: vi.fn(async () => (photosOnServer ? [{ entity_id: 'row', n: photosOnServer }] : [])),
  } as unknown as Tx;
  return { db, findMany };
}

const context = (db: Tx) =>
  new GuardContext(
    db,
    { id: 'app', projectId: 'p' } as EngineApplication,
    { userId: 'u', kind: 'volunteer', access: { grants: [], instanceRevokes: [] } } as never,
    {},
    { now: () => new Date() } as never,
    'completed',
  );

describe('the photo guards of a completion', () => {
  it("read the rows' photos once for both checks of one move", async () => {
    const { db, findMany } = database(1);
    const ctx = context(db);
    expect(await GUARDS['photos.required_per_rule'](ctx)).toBe(true);
    expect(await GUARDS['photos.not_pending_sync'](ctx)).toBe(true);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('refuse while the photo is not on the server', async () => {
    const ctx = context(database(0).db);
    expect(await GUARDS['photos.required_per_rule'](ctx)).toBe(false);
    expect(await GUARDS['photos.not_pending_sync'](ctx)).toBe(false);
  });
});
