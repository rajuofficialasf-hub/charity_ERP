import { DAEE_VOLUNTEER_TYPES, EXAM_TYPES } from '@css/shared';
import { GENDERS } from '@css/shared/registration';
import { z } from 'zod';
import { dateTime, recordOf } from './common';

/** The Local দায়ী an approved family is given (contract `ApplicationDaee`). */
export const applicationDaeeSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  /** The day the দায়ী took the family. */
  since: z.string(),
});
export type ApplicationDaee = z.infer<typeof applicationDaeeSchema>;

/** A দায়ী the office may give a family (contract `DaeeCandidate`). */
export const daeeCandidateSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  type: z.enum(DAEE_VOLUNTEER_TYPES),
  gender: z.enum(GENDERS).nullable(),
  /** The families the দায়ী teaches now on this project. */
  activeCount: z.number().int(),
  /** Whether the দায়ী teaches this family now. */
  current: z.boolean(),
  /** Whether the beneficiary may be given this দায়ী: a woman takes only a woman. */
  allowed: z.boolean(),
});
export type DaeeCandidate = z.infer<typeof daeeCandidateSchema>;

/** One person's result of an exam of the dawah classes (contract `ApplicationExamResult`). */
export const applicationExamResultSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: z.enum(EXAM_TYPES),
  heldOn: z.string(),
  score: z.number().nullable(),
  passed: z.boolean(),
  /** The family member who sat it, null for the beneficiary; on the profile the name needs the household. */
  familyMember: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  conductedBy: z.object({ id: z.uuid(), name: z.string() }),
  recordedAt: dateTime,
});
export type ApplicationExamResult = z.infer<typeof applicationExamResultSchema>;
export const applicationExamResultRecordSchema = recordOf(applicationExamResultSchema);
export type ApplicationExamResultRecord = z.infer<typeof applicationExamResultRecordSchema>;

/** The exams of an application's family in its project (contract `ApplicationExams`). */
export const applicationExamsSchema = z.object({
  results: z.array(applicationExamResultSchema),
  /** The beneficiary's own latest final result, which decides. */
  latestFinal: z.object({ heldOn: z.string(), passed: z.boolean() }).nullable(),
  mayRecord: z.boolean(),
  /** The family members a result may name, for a reader who may enter one; a name only for a reader of the household. */
  members: z.array(z.object({ id: z.uuid(), name: z.string().nullable() })),
});
export type ApplicationExams = z.infer<typeof applicationExamsSchema>;
