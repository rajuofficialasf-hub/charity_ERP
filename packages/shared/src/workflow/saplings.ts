import { z } from 'zod';

/**
 * The most saplings one number of an application may hold: the bound of a dispatch's quantity, a
 * limit of the field and not of the business, which sets none.
 */
export const UNITS_MAX = 100_000;

/** A number of saplings: asked, recommended at a visit, or fixed at the approval. */
export const unitsSchema = z.int().min(1).max(UNITS_MAX);

/** The most applications one request gives a volunteer; more are sent in parts. */
export const APPLICATIONS_PER_REQUEST = 50;

const distinct = (ids: string[]) => new Set(ids).size === ids.length;

/**
 * Giving applications to a volunteer of the project (contract `ApplicationVolunteersRequest`):
 * the applications with the version the list showed for each, and the volunteer who verifies
 * them on site and later gives them their saplings.
 */
export const applicationVolunteersSchema = z.strictObject({
  volunteerUserId: z.uuid(),
  applications: z
    .array(
      z.strictObject({
        clientUuid: z.uuid(),
        applicationId: z.uuid(),
        ifMatch: z.string().max(64),
      }),
    )
    .min(1)
    .max(APPLICATIONS_PER_REQUEST)
    .refine(
      (rows) => distinct(rows.map((r) => r.clientUuid)),
      'each application needs its own clientUuid',
    )
    .refine((rows) => distinct(rows.map((r) => r.applicationId)), 'an application appears twice'),
});
export type ApplicationVolunteersBody = z.infer<typeof applicationVolunteersSchema>;
