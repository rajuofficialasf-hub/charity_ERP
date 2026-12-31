import { describe, expect, it } from 'vitest';
import { buildsHouses, workOf } from './work-kind';

describe('the stage by stage work of a workflow', () => {
  it('builds houses on house construction only, not tube wells or work given out', () => {
    expect(buildsHouses('construction')).toBe(true);
    expect(buildsHouses('advance_voucher')).toBe(false);
    expect(buildsHouses('distribution')).toBe(false);
    expect(buildsHouses(undefined)).toBe(false);
    expect(workOf('advance_voucher').kind).toBe('tube_well');
  });
});
