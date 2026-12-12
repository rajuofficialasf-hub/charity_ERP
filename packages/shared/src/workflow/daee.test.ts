import { describe, expect, it } from 'vitest';
import { daeeAssignSchema, daeeGenderAllowed } from './daee.js';

const USER = '01900000-0000-7000-8000-0000000000d1';

describe('the দায়ী of a family', () => {
  it('gives a female beneficiary only a female দায়ী', () => {
    expect(daeeGenderAllowed('female', 'female')).toBe(true);
    expect(daeeGenderAllowed('female', 'male')).toBe(false);
    expect(daeeGenderAllowed('female', null)).toBe(false);
  });

  it('gives any other beneficiary a দায়ী of either gender', () => {
    for (const daee of ['female', 'male', null]) expect(daeeGenderAllowed('male', daee)).toBe(true);
  });

  it('takes the দায়ী’s user and nothing else', () => {
    expect(daeeAssignSchema.parse({ volunteerUserId: USER })).toEqual({ volunteerUserId: USER });
    expect(daeeAssignSchema.safeParse({ volunteerUserId: 'daee-1' }).success).toBe(false);
    expect(daeeAssignSchema.safeParse({ volunteerUserId: USER, gender: 'female' }).success).toBe(
      false,
    );
  });
});
