import { z } from 'zod';
import { bilingual, tabPageOf } from './common';

const person = z.object({ userId: z.uuid(), name: z.string() });

/** An approved house of a construction project with its stage and its two people. */
export const houseSchema = z.object({
  id: z.uuid(),
  appNo: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  districtName: bilingual,
  unionName: bilingual,
  status: z.enum(['approved', 'implementation', 'completed']),
  /** The stage the house stands at; null until both its people are given. */
  stage: z.string().nullable(),
  paidVolunteer: person.nullable(),
  daee: person.nullable(),
  /** Whether the reader may give the house its people now. */
  mayAssignWorkers: z.boolean(),
  /** The version the house is given its people under. */
  etag: z.string(),
});
export type House = z.infer<typeof houseSchema>;
export const housePageSchema = tabPageOf(houseSchema);
export type HousePage = z.infer<typeof housePageSchema>;

/** How many houses stand at each stage in the reader's reach. */
export const houseSummarySchema = z.object({
  total: z.number().int(),
  notStarted: z.number().int(),
  ready: z.number().int(),
  completed: z.number().int(),
  stages: z.array(z.object({ key: z.string(), label: bilingual, count: z.number().int() })),
  paidVolunteers: z.array(person),
});
export type HouseSummary = z.infer<typeof houseSummarySchema>;

const candidate = person.extend({
  /** The houses the person holds now in this work on the project. */
  activeCount: z.number().int(),
  /** How many of the chosen houses the person may take. */
  fits: z.number().int(),
});
export const houseWorkerCandidatesSchema = z.object({
  paidVolunteers: z.array(candidate),
  daees: z.array(candidate),
});
export type HouseWorkerCandidate = z.infer<typeof candidate>;
export type HouseWorkerCandidates = z.infer<typeof houseWorkerCandidatesSchema>;
