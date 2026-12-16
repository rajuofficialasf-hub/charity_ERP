import { z } from 'zod';
import { HOUSE_WORKER_KINDS } from './workers.js';

/** The stage filter's value for the houses whose work has not started: a person is missing. */
export const NOT_STARTED = 'not_started';

/**
 * The filters of a project's houses (contract `GET /projects/{projectId}/houses`): the stage a
 * house stands at, the person it still lacks, its paid volunteer, its area and a search by the
 * name or the application number.
 */
export const houseFilterSchema = z.strictObject({
  q: z.string().max(200).optional(),
  stage: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .optional(),
  missing: z.enum(HOUSE_WORKER_KINDS).optional(),
  paidVolunteerUserId: z.uuid().optional(),
  districtId: z.uuid().optional(),
  unionId: z.uuid().optional(),
});
export type HouseFilter = z.infer<typeof houseFilterSchema>;
