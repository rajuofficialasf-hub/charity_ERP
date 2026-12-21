import { describe, expect, it } from 'vitest';
import { endedUndone, stagedWork } from './staged-work.js';

describe('work that ended without being done', () => {
  const house = stagedWork('construction')!;
  const tubeWell = stagedWork('advance_voucher')!;

  it('is work closed with any outcome but the one its workflow gives finished work', () => {
    expect(endedUndone(house, { status: 'closed', outcome: 'not_built' })).toBe(true);
    expect(endedUndone(house, { status: 'closed', outcome: null })).toBe(true);
    expect(endedUndone(tubeWell, { status: 'closed', outcome: 'not_installed' })).toBe(true);
  });

  it('is not work finished before its project closed, nor work still going on', () => {
    expect(endedUndone(house, { status: 'closed', outcome: 'built' })).toBe(false);
    expect(endedUndone(tubeWell, { status: 'closed', outcome: 'installed' })).toBe(false);
    expect(endedUndone(tubeWell, { status: 'completed', outcome: 'installed' })).toBe(false);
    expect(endedUndone(house, { status: 'implementation', outcome: null })).toBe(false);
  });

  it('knows no stage by stage work on another workflow', () => {
    expect(stagedWork('distribution')).toBeNull();
  });
});
