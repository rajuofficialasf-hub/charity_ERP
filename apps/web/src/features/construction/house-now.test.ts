import { describe, expect, it } from 'vitest';
import type { QueuedUpdate } from '../../offline/construction-store';
import { houseNow, type HouseOfSet, mayTakeBack } from './house-now';

// A house as the phone shows it: the last pull with the phone's own updates laid over it.

const HOUSE = 'house-1';
const TODAY = '2026-12-16';
const house = (change: Partial<HouseOfSet> = {}): HouseOfSet => ({
  applicationId: HOUSE,
  appNo: null,
  beneficiaryName: null,
  village: null,
  status: 'implementation',
  stages: [
    { key: 'earth', status: 'pending' },
    { key: 'roof', status: 'pending' },
  ],
  currentStage: 'earth',
  mayRecord: true,
  stuckIssueOpen: false,
  money: null,
  receiverName: null,
  lastUpdate: null,
  ...change,
});
const update = (change: Partial<QueuedUpdate> = {}): QueuedUpdate => ({
  clientUuid: 'u-1',
  applicationId: HOUSE,
  stage: 'earth',
  outcome: 'in_progress',
  on: TODAY,
  state: 'pending',
  failureCode: null,
  failureParams: null,
  serverId: null,
  ahead: true,
  photosWaiting: 0,
  photosRefused: [],
  createdAt: new Date('2026-12-16T04:00:00Z'),
  ...change,
});
const statuses = (h: { stages: { status: string }[] }) => h.stages.map((s) => s.status);

describe('a house with the updates of the phone', () => {
  it('moves on by each update, and is closed to more once every stage is done', () => {
    const one = houseNow(house(), [update({ outcome: 'stage_done' })]);
    expect(statuses(one)).toEqual(['completed', 'in_progress']);
    expect([one.currentStage, one.mayRecord]).toEqual(['roof', true]);
    const both = houseNow(house(), [
      update({ outcome: 'stage_done' }),
      update({ clientUuid: 'u-2', stage: 'roof', outcome: 'stage_done' }),
    ]);
    expect([both.currentStage, both.mayRecord, both.last?.clientUuid]).toEqual([
      null,
      false,
      'u-2',
    ]);
  });

  it('is stuck until a later update says it goes on, while the problem stays told', () => {
    const stuck = houseNow(house(), [update({ outcome: 'blocked' })]);
    expect([statuses(stuck)[0], stuck.stuckIssueOpen]).toEqual(['blocked', true]);
    const on = houseNow(house(), [update({ outcome: 'blocked' }), update({ clientUuid: 'u-2' })]);
    expect([statuses(on)[0], on.stuckIssueOpen]).toEqual(['in_progress', true]);
  });

  it('counts neither a refused update, nor another house’s, nor one the pull already knows', () => {
    const now = houseNow(house(), [
      update({ outcome: 'stage_done', state: 'failed', ahead: false }),
      update({ clientUuid: 'u-2', applicationId: 'house-2', outcome: 'stage_done' }),
      update({ clientUuid: 'u-3', outcome: 'stage_done', state: 'synced', ahead: false }),
    ]);
    expect(now.currentStage).toBe('earth');
    expect(now.last).toBeNull();
    expect(now.refused.map((u) => u.clientUuid)).toEqual(['u-1']);
  });

  it('counts the photos of every update still to go up, and names the refused ones apart', () => {
    const refusedPhoto = { id: 'p-1', failureCode: 'file.duplicate' };
    const now = houseNow(house(), [
      update({ state: 'synced', serverId: 's-1', ahead: false, photosWaiting: 1 }),
      update({ clientUuid: 'u-2', photosWaiting: 2, photosRefused: [refusedPhoto] }),
    ]);
    expect([now.photosWaiting, now.photosRefused]).toEqual([3, [refusedPhoto]]);
  });

  it('may be taken back before it is sent on any day, after it only on its own day', () => {
    const may = (...queued: QueuedUpdate[]) => mayTakeBack(houseNow(house(), queued), TODAY);
    expect(may(update({ on: '2026-12-10' }))).toBe(true);
    expect(may(update({ state: 'syncing' }))).toBe(false);
    const sent = { state: 'synced', serverId: 's-1' } as const;
    expect(may(update(sent))).toBe(true);
    expect(may(update({ ...sent, on: '2026-12-15' }))).toBe(false);
    const held = { id: 's-1', stage: 'earth', outcome: 'in_progress', on: TODAY } as const;
    const known = (change: Partial<HouseOfSet>) => mayTakeBack(houseNow(house(change), []), TODAY);
    expect(known({ lastUpdate: { ...held, own: true } })).toBe(true);
    expect(known({ lastUpdate: { ...held, own: false } })).toBe(false);
    expect(known({ lastUpdate: { ...held, own: true }, status: 'completed' })).toBe(false);
  });
});
