import { describe, expect, it } from 'vitest';
import { mapData, numberedPage, ok, page } from './send.js';

// The field mask changes only the data of a handler result (docs/security/RBAC.md, "Field-level
// protection").
describe('mapData', () => {
  const upper = (data: unknown) => String(data).toUpperCase();

  it('maps a plain result', () => {
    expect(mapData('a', upper)).toBe('A');
  });

  it('maps the data of ok() and page() and keeps their meta', () => {
    expect(mapData(ok('a', { etag: 'x' }), upper)).toEqual(ok('A', { etag: 'x' }));
    const meta = { nextCursor: 'c', prevCursor: null, limit: 10 };
    const mapped = mapData(page(['a', 'b'], meta), (rows) => (rows as string[]).map(upper));
    expect(mapped).toEqual(page(['A', 'B'], meta));
  });
});

// A list read by page number has no cursors (docs/api/API_STANDARDS.md, "Pagination: keyset cursors").
describe('numberedPage', () => {
  it('gives the rows with the size asked for, the whole count and no cursor', () => {
    expect(numberedPage({ rows: ['a', 'b'], total: 7 }, 2)).toEqual(
      page(['a', 'b'], { limit: 2, total: 7, nextCursor: null, prevCursor: null }),
    );
  });

  it('keeps the whole count on a page without rows', () => {
    expect(numberedPage({ rows: [], total: 7 }, 2)).toEqual(
      page([], { limit: 2, total: 7, nextCursor: null, prevCursor: null }),
    );
  });
});
