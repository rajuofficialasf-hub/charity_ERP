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

/** A database with a house whose one stage was written as done, with the photos on the server. */
function house(opts: { workflow?: string; outcome?: string; announced?: number; photos?: number }) {
  const { workflow = 'construction', outcome = 'stage_done', announced = 1, photos = 0 } = opts;
  return {
    distribution: { findMany: vi.fn(async () => []) },
    project: {
      findUniqueOrThrow: vi.fn(async () => ({ workflowDefinition: { key: workflow } })),
    },
    projectComponent: {
      findUnique: vi.fn(async () => ({
        settings: { list: [{ key: 'roof', label: { bn: 'ছাদ', en: 'Roof' } }] },
      })),
    },
    activity: {
      findMany: vi.fn(async () => [
        { id: 'u', stage: 'roof', outcome, doneAt: new Date(), photosExpected: announced },
      ]),
    },
    $queryRaw: vi.fn(async () => (photos ? [{ entity_id: 'u', n: photos }] : [])),
  } as unknown as Tx;
}

describe('the guards of a finished house', () => {
  const answers = async (db: Tx) => {
    const ctx = context(db);
    return [
      await GUARDS['stages.all_completed'](ctx),
      await GUARDS['evidence.photo_present'](ctx),
      await GUARDS['photos.not_pending_sync'](ctx),
    ];
  };

  it('let a house go on once its stages are done with their photos', async () => {
    expect(await answers(house({ photos: 1 }))).toEqual([true, true, true]);
  });

  it('tell an open stage, a missing photo and a waiting photo apart', async () => {
    expect(await answers(house({ outcome: 'in_progress', announced: 0 }))).toEqual([
      false,
      false,
      true,
    ]);
    expect(await answers(house({}))).toEqual([true, false, false]);
    expect(await answers(house({ announced: 2, photos: 1 }))).toEqual([true, true, false]);
  });

  it('read the stages of a tube well as those of a house', async () => {
    const tubeWell = (opts: object) => house({ workflow: 'advance_voucher', ...opts });
    expect(await answers(tubeWell({ photos: 1 }))).toEqual([true, true, true]);
    expect(await answers(tubeWell({ outcome: 'in_progress', announced: 0 }))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('refuse the stages of a project whose applications are not worked stage by stage', async () => {
    const ctx = context(house({ workflow: 'distribution' }));
    await expect(GUARDS['stages.all_completed'](ctx)).rejects.toThrow('workflow.guard_not_built');
  });
});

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
