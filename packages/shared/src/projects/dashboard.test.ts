import { describe, expect, it } from 'vitest';
import { UNCOUNTED_STATES } from '../volunteers/index.js';
import { APPLICATION_STATES } from '../workflow/actions.js';
import {
  DASHBOARD_TABLE_LIMIT,
  DASHBOARD_TABLE_MAX_LIMIT,
  DASHBOARD_TABLE_MAX_PAGE,
  dashboardFilterSchema,
  dashboardTableQuerySchema,
  FUNNEL_STATES,
  narrowestArea,
} from './dashboard.js';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe('the funnel of the project dashboard', () => {
  it('holds every counted state but the two that stand beside it, each once', () => {
    const placed = [...FUNNEL_STATES, 'waitlisted', 'rejected', ...UNCOUNTED_STATES];
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual([...APPLICATION_STATES].sort());
  });
});

describe('the area filter of the project dashboard', () => {
  it('takes each level alone or together, and nothing else', () => {
    expect(dashboardFilterSchema.parse({})).toEqual({});
    const all = { divisionId: id(1), districtId: id(2), upazilaId: id(3), unionId: id(4) };
    expect(dashboardFilterSchema.parse(all)).toEqual(all);
    expect(dashboardFilterSchema.safeParse({ divisionId: 'dhaka' }).success).toBe(false);
    expect(dashboardFilterSchema.safeParse({ regionId: id(1) }).success).toBe(false);
  });

  it('names the narrowest place of the filter', () => {
    expect(narrowestArea({})).toBeNull();
    expect(narrowestArea({ divisionId: id(1) })).toEqual({ level: 'division', id: id(1) });
    expect(narrowestArea({ divisionId: id(1), districtId: id(2) })).toEqual({
      level: 'district',
      id: id(2),
    });
    expect(narrowestArea({ districtId: id(2), upazilaId: id(3) })).toEqual({
      level: 'upazila',
      id: id(3),
    });
    expect(
      narrowestArea({ divisionId: id(1), districtId: id(2), upazilaId: id(3), unionId: id(4) }),
    ).toEqual({ level: 'union', id: id(4) });
  });
});

describe('a table of the project dashboard', () => {
  it('starts at the first page with the default size, and reads numbers from the address', () => {
    expect(dashboardTableQuerySchema.parse({})).toEqual({ page: 1, limit: DASHBOARD_TABLE_LIMIT });
    expect(dashboardTableQuerySchema.parse({ page: '3', limit: '10', districtId: id(2) })).toEqual({
      page: 3,
      limit: 10,
      districtId: id(2),
    });
  });

  it('refuses a page or a size outside its bounds', () => {
    const refused = (query: Record<string, unknown>) =>
      dashboardTableQuerySchema.safeParse(query).success === false;
    expect(refused({ page: 0 })).toBe(true);
    expect(refused({ page: DASHBOARD_TABLE_MAX_PAGE + 1 })).toBe(true);
    expect(refused({ page: 1.5 })).toBe(true);
    expect(refused({ limit: 0 })).toBe(true);
    expect(refused({ limit: DASHBOARD_TABLE_MAX_LIMIT + 1 })).toBe(true);
    expect(dashboardTableQuerySchema.parse({ limit: DASHBOARD_TABLE_MAX_LIMIT }).limit).toBe(
      DASHBOARD_TABLE_MAX_LIMIT,
    );
  });
});
