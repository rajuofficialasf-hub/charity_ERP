import { z } from 'zod';

/** The two people a house needs before its work starts, by the kind of their work assignment. */
export const HOUSE_WORKER_KINDS = ['paid_volunteer', 'local_daee'] as const;
export type HouseWorkerKind = (typeof HOUSE_WORKER_KINDS)[number];

/** The most houses one request gives their people; more are sent in parts. */
export const HOUSES_PER_REQUEST = 50;

const distinct = (ids: string[]) => new Set(ids).size === ids.length;

/**
 * Giving houses their people (contract `HouseWorkersRequest`): the houses with the version the
 * list showed for each, and either person or both for all of them.
 */
export const houseWorkersSchema = z
  .strictObject({
    houses: z
      .array(
        z.strictObject({
          clientUuid: z.uuid(),
          applicationId: z.uuid(),
          ifMatch: z.string().max(64),
        }),
      )
      .min(1)
      .max(HOUSES_PER_REQUEST)
      .refine(
        (rows) => distinct(rows.map((r) => r.clientUuid)),
        'each house needs its own clientUuid',
      )
      .refine((rows) => distinct(rows.map((r) => r.applicationId)), 'a house appears twice'),
    paidVolunteerUserId: z.uuid().optional(),
    daeeUserId: z.uuid().optional(),
  })
  .refine(
    (b) => b.paidVolunteerUserId !== undefined || b.daeeUserId !== undefined,
    'name a paid volunteer, a Local daee or both',
  );
export type HouseWorkersBody = z.infer<typeof houseWorkersSchema>;

/** The people who may be given to the chosen houses: one house or several, by repeated `houseId`. */
export const houseWorkerCandidateQuery = z.object({
  houseId: z
    .union([z.uuid(), z.array(z.uuid())])
    .transform((v) => [...new Set(Array.isArray(v) ? v : [v])])
    .refine((ids) => ids.length > 0 && ids.length <= HOUSES_PER_REQUEST, 'up to fifty houses'),
});
export type HouseWorkerCandidateQuery = z.infer<typeof houseWorkerCandidateQuery>;
