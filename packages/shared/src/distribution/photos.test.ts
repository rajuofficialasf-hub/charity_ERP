import { describe, expect, it } from 'vitest';
import { photosComplete, photosNeeded } from './photos.js';

describe('the photos a distribution row needs', () => {
  it('asks the beneficiary’s own photo door to door', () => {
    expect(photosNeeded('individual', 'distributed')).toEqual({ own: 1, group: false });
    expect(photosNeeded('individual', 'partial')).toEqual({ own: 1, group: false });
  });

  it('asks only the day’s group photo when everyone is gathered', () => {
    expect(photosNeeded('group', 'distributed')).toEqual({ own: 0, group: true });
    expect(photosNeeded('group', 'partial')).toEqual({ own: 0, group: true });
  });

  it('asks both under the rule "both"', () => {
    expect(photosNeeded('both', 'distributed')).toEqual({ own: 1, group: true });
  });

  it('asks each beneficiary’s own photo under a rule set per application kind', () => {
    expect(photosNeeded('per_application_type', 'distributed')).toEqual({ own: 1, group: false });
    expect(photosNeeded('per_application_type', 'partial')).toEqual({ own: 1, group: false });
  });

  it('asks a photo of the damage whatever the rule', () => {
    for (const rule of ['individual', 'group', 'both'] as const)
      expect(photosNeeded(rule, 'damaged')).toEqual({ own: 1, group: false });
  });

  it('asks no photo when nothing is handed over', () => {
    for (const outcome of ['later', 'absent', 'shortage', 'deceased_relocated'] as const)
      for (const rule of ['individual', 'group', 'both'] as const)
        expect(photosNeeded(rule, outcome), `${rule} ${outcome}`).toEqual({
          own: 0,
          group: false,
        });
  });
});

describe('whether a row’s photos are complete', () => {
  it('is complete when the own photos and the group photo it needs are there', () => {
    expect(photosComplete({ own: 1, group: true }, { own: 1, group: true })).toBe(true);
    expect(photosComplete({ own: 1, group: false }, { own: 2, group: false })).toBe(true);
    expect(photosComplete({ own: 0, group: false }, { own: 0, group: false })).toBe(true);
  });

  it('is not complete while an own photo or the group photo is missing', () => {
    expect(photosComplete({ own: 1, group: false }, { own: 0, group: true })).toBe(false);
    expect(photosComplete({ own: 0, group: true }, { own: 3, group: false })).toBe(false);
  });
});
