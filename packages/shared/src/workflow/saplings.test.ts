import { describe, expect, it } from 'vitest';
import {
  APPLICATIONS_PER_REQUEST,
  applicationVolunteersSchema,
  UNITS_MAX,
  unitsSchema,
} from './saplings.js';

const row = () => ({
  clientUuid: crypto.randomUUID(),
  applicationId: crypto.randomUUID(),
  ifMatch: '"v1"',
});

describe('a number of saplings', () => {
  it('is a whole number from 1 to the bound of a dispatch', () => {
    expect(unitsSchema.safeParse(1).success).toBe(true);
    expect(unitsSchema.safeParse(UNITS_MAX).success).toBe(true);
    for (const n of [0, -3, UNITS_MAX + 1, 2.5])
      expect(unitsSchema.safeParse(n).success).toBe(false);
  });
});

describe('giving applications to a volunteer', () => {
  it('takes one volunteer and up to fifty applications, each once', () => {
    const volunteerUserId = crypto.randomUUID();
    expect(
      applicationVolunteersSchema.safeParse({ volunteerUserId, applications: [row()] }).success,
    ).toBe(true);
    const many = Array.from({ length: APPLICATIONS_PER_REQUEST + 1 }, row);
    expect(
      applicationVolunteersSchema.safeParse({ volunteerUserId, applications: many }).success,
    ).toBe(false);
    expect(
      applicationVolunteersSchema.safeParse({ volunteerUserId, applications: [] }).success,
    ).toBe(false);
    const twice = row();
    expect(
      applicationVolunteersSchema.safeParse({
        volunteerUserId,
        applications: [twice, { ...row(), applicationId: twice.applicationId }],
      }).success,
    ).toBe(false);
    expect(
      applicationVolunteersSchema.safeParse({
        volunteerUserId,
        applications: [twice, { ...row(), clientUuid: twice.clientUuid }],
      }).success,
    ).toBe(false);
    expect(applicationVolunteersSchema.safeParse({ applications: [row()] }).success).toBe(false);
  });
});
