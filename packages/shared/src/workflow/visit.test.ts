import { describe, expect, it } from 'vitest';
import { visitRecordSchema } from './visit.js';

const CLIENT = '01900000-0000-7000-8000-0000000000e1';

describe('the field visit request', () => {
  it('takes what was found, trimmed, with one of the three recommendations', () => {
    for (const recommendation of ['approve', 'reject', 'revisit'] as const) {
      expect(
        visitRecordSchema.parse({ clientUuid: CLIENT, comment: '  ঘর ভাঙা ', recommendation }),
      ).toEqual({ clientUuid: CLIENT, comment: 'ঘর ভাঙা', recommendation });
    }
    expect(
      visitRecordSchema.parse({
        clientUuid: CLIENT,
        comment: 'ক'.repeat(2000),
        recommendation: 'approve',
      }).comment,
    ).toHaveLength(2000);
  });

  it('refuses an empty finding, one over 2,000 characters, another recommendation, a bad client id and an unknown key', () => {
    const base = { clientUuid: CLIENT, comment: 'ঘর ভাঙা', recommendation: 'approve' };
    expect(visitRecordSchema.safeParse({ ...base, comment: '   ' }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ ...base, comment: 'ক'.repeat(2001) }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ ...base, recommendation: 'maybe' }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ ...base, clientUuid: 'visit-1' }).success).toBe(false);
    expect(visitRecordSchema.safeParse({ ...base, visitedBy: 'x' }).success).toBe(false);
  });
});
