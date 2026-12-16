import { describe, expect, it } from 'vitest';
import { successionSchema } from './succession.js';

const MEMBER = '01900000-0000-7000-8000-000000000001';
const base = { status: 'deceased', reason: 'পরিবারের বড় ছেলে' } as const;
const refusedAt = (body: unknown) =>
  successionSchema.safeParse(body).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('the decision on a house whose owner died or moved away', () => {
  it('takes a listed member, or a name with the relation', () => {
    expect(refusedAt({ ...base, outcome: 'family_member', familyMemberId: MEMBER })).toEqual([]);
    expect(
      refusedAt({ ...base, outcome: 'family_member', name: 'রহিম', relationshipCode: 'son' }),
    ).toEqual([]);
    expect(refusedAt({ ...base, status: 'relocated', outcome: 'not_built' })).toEqual([]);
  });

  it('asks who receives the house, and the reason of every decision', () => {
    expect(refusedAt({ ...base, outcome: 'family_member' })).toEqual(['name', 'relationshipCode']);
    expect(
      refusedAt({ ...base, outcome: 'family_member', name: '  ', relationshipCode: 'son' }),
    ).toEqual(['name']);
    expect(refusedAt({ ...base, outcome: 'not_built', reason: ' ' })).toEqual(['reason']);
  });

  it('names nobody for a house not built, and no second name for a listed member', () => {
    expect(
      refusedAt({ ...base, outcome: 'not_built', familyMemberId: MEMBER, name: 'রহিম' }),
    ).toEqual(['familyMemberId', 'name']);
    expect(
      refusedAt({ ...base, outcome: 'family_member', familyMemberId: MEMBER, name: 'রহিম' }),
    ).toEqual(['name']);
  });
});
