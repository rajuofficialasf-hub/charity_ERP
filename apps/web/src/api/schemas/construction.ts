import { z } from 'zod';
import { PROGRESS_OUTCOMES, STAGE_STATUSES } from '@css/shared/construction';
import { bilingual, dateTime, tabPageOf } from './common';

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
  /** Whether the latest update says the work of the current stage is stuck. */
  stuck: z.boolean(),
  /** The latest day an update was written for; null before the first. */
  updatedOn: z.iso.date().nullable(),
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

/** Where a house stands, how it got there and what the reader may do (contract `HouseProgress`). */
export const houseProgressSchema = z.object({
  applicationId: z.uuid(),
  status: z.enum(['approved', 'implementation', 'completed', 'closed']),
  /** The stage the house stands at; null once every stage is done. */
  currentStage: z.string().nullable(),
  stages: z.array(
    z.object({
      key: z.string(),
      label: bilingual,
      status: z.enum(STAGE_STATUSES),
      startedAt: dateTime.nullable(),
      completedAt: dateTime.nullable(),
    }),
  ),
  /** Newest first, those taken back included. */
  updates: z.array(
    z.object({
      id: z.uuid(),
      stage: z.string(),
      outcome: z.enum(PROGRESS_OUTCOMES),
      on: z.iso.date(),
      at: dateTime,
      by: person.nullable(),
      comment: z.string().nullable(),
      /** The photos the writer announced; more than `photoFileIds` while some wait. */
      photoCount: z.number().int(),
      photoFileIds: z.array(z.uuid()),
      withdrawn: z
        .object({ at: dateTime, by: person.nullable(), reason: z.string().nullable() })
        .nullable(),
      mayWithdraw: z.boolean(),
    }),
  ),
  mayRecord: z.boolean(),
  mayStepBack: z.boolean(),
  /** What the completion still waits for. */
  missing: z.object({
    stages: z.number().int(),
    photosOf: z.array(z.string()),
    photosWaiting: z.number().int(),
    openIssues: z.number().int(),
  }),
  /** Whether an earlier stuck update's issue is open, so the next one tells no problem. */
  stuckIssueOpen: z.boolean(),
  /** Null for a reader who may not see a house's vouchers. */
  vouchers: z.array(z.object({ fileId: z.uuid(), mime: z.string(), at: dateTime })).nullable(),
  mayAddVoucher: z.boolean(),
  mayComplete: z.boolean(),
  completed: z.object({ at: dateTime, by: person.nullable() }).nullable(),
  etag: z.string(),
});
export type HouseProgress = z.infer<typeof houseProgressSchema>;
