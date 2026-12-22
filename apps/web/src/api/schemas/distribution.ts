import { courierAddressSchema } from '@css/shared/distribution';
import { z } from 'zod';
import { date, dateTime } from './common';

/** A dispatch of packages with its receipt once confirmed (`GET /me/projects/{id}/dispatches`). */
export const dispatchSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  volunteerId: z.uuid(),
  volunteerName: z.string(),
  quantity: z.number().int(),
  dispatchedOn: date,
  courierAddress: courierAddressSchema,
  note: z.string().nullable(),
  recordedAt: dateTime,
  receipt: z
    .object({
      receivedQuantity: z.number().int(),
      receivedOn: date,
      plannedOn: date,
      shortfallReason: z.string().nullable(),
      receivedAt: dateTime,
    })
    .nullable(),
});
export type Dispatch = z.infer<typeof dispatchSchema>;

/** The volunteer's stock account on a project (`GET /me/projects/{id}/stock`). */
export const volunteerStockSchema = z.object({
  volunteerId: z.uuid(),
  volunteerName: z.string(),
  sent: z.number().int(),
  received: z.number().int(),
  distributed: z.number().int(),
  remaining: z.number().int(),
  damaged: z.number().int(),
  shortage: z.number().int(),
  difference: z.number().int(),
  balanced: z.boolean(),
  remainder: z
    .object({
      quantity: z.number().int(),
      note: z.string().nullable(),
      reportedAt: dateTime,
      verifiedAt: dateTime.nullable(),
      verifiedByName: z.string().nullable(),
      version: z.string(),
    })
    .nullable(),
});
export type VolunteerStock = z.infer<typeof volunteerStockSchema>;

/** The stock cells of one volunteer or of the project's total. */
export const stockCellsSchema = z.object({
  sent: z.number().int(),
  received: z.number().int(),
  distributed: z.number().int(),
  remaining: z.number().int(),
  damaged: z.number().int(),
  shortage: z.number().int(),
  difference: z.number().int(),
  balanced: z.boolean(),
});
export type StockCells = z.infer<typeof stockCellsSchema>;

/** The office's stock account of a project (`GET /projects/{id}/stock`). */
export const projectStockSchema = z.object({
  total: stockCellsSchema,
  volunteers: z.array(volunteerStockSchema),
});
export type ProjectStock = z.infer<typeof projectStockSchema>;

/** A page of the project's dispatches (`GET /projects/{id}/dispatches`). */
export const dispatchPageSchema = z.object({
  data: z.array(dispatchSchema),
  meta: z.object({ nextCursor: z.string().nullable().optional() }),
});
export type DispatchPage = z.infer<typeof dispatchPageSchema>;

/** A row of the office's day list: which application was given what on which day, from whom. */
export const distributionDaySchema = z.object({
  id: z.uuid(),
  on: date,
  outcome: z.enum(['distributed', 'partial']),
  /** The saplings the row gave, on a session that counts them; null where it gives one package. */
  units: z.number().int().nullable(),
  application: z.object({
    id: z.uuid(),
    appNo: z.string().nullable(),
    kindCode: z.string().nullable(),
    name: z.string().nullable(),
    village: z.string().nullable(),
  }),
  volunteer: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});
export type DistributionDay = z.infer<typeof distributionDaySchema>;

/** A page of the day list (`GET /projects/{id}/distribution-days`), counted. */
export const distributionDayPageSchema = z.object({
  data: z.array(distributionDaySchema),
  meta: z.object({ total: z.number().int().optional() }),
});
export type DistributionDayPage = z.infer<typeof distributionDayPageSchema>;
