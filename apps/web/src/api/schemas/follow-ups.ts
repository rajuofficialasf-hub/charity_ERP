import { FOLLOW_UP_METHODS, followUpAnswersSchema } from '@css/shared/beneficiaries';
import { z } from 'zod';
import { dateTime } from './common';

/** One follow-up evaluation of a beneficiary, for the office only (contract `FollowUp`). */
export const followUpSchema = z.object({
  id: z.uuid(),
  beneficiaryId: z.uuid(),
  project: z.object({ id: z.uuid(), nameBn: z.string(), nameEn: z.string() }).nullable(),
  /** How the official checked; only an earlier follow-up has it, and answers. */
  method: z.enum(FOLLOW_UP_METHODS).nullable(),
  evaluatedOn: z.string(),
  evaluatedBy: z.object({ id: z.uuid(), name: z.string() }),
  recordedAt: dateTime,
  answers: followUpAnswersSchema,
  remarks: z.string().nullable(),
  /** Its photos, oldest first. */
  photos: z.array(z.uuid()),
});
export type FollowUp = z.infer<typeof followUpSchema>;

/** A page of follow-ups, read with its envelope for the number in all. */
export const followUpPageSchema = z.object({
  data: z.array(followUpSchema),
  meta: z.object({ total: z.number().int() }),
});
export type FollowUpPage = z.infer<typeof followUpPageSchema>;
