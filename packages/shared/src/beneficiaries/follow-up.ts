import { z } from 'zod';
import { pageQueryFields } from '../paging.js';

/** How an official checked on the beneficiary: by a visit or by phone. */
export const FOLLOW_UP_METHODS = ['visit', 'phone'] as const;
export const followUpMethod = z.enum(FOLLOW_UP_METHODS);
export type FollowUpMethod = z.infer<typeof followUpMethod>;

/** The kinds of answer a follow-up question takes. */
export type FollowUpAnswerType = 'yes_no' | 'taka' | 'text';

/**
 * The follow-up questions of a self-reliance family, in the order they are asked: whether the
 * business started, the current monthly income, whether it still runs, the monthly profit (a loss
 * below zero) and the main problem. Every one may stay unanswered, since a phone call may not reach
 * them all.
 */
export const FOLLOW_UP_QUESTIONS = [
  { code: 'business_started', type: 'yes_no' },
  { code: 'current_income', type: 'taka' },
  { code: 'business_running', type: 'yes_no' },
  { code: 'profit', type: 'taka' },
  { code: 'main_problem', type: 'text' },
] as const satisfies readonly { code: string; type: FollowUpAnswerType }[];
export type FollowUpQuestion = (typeof FOLLOW_UP_QUESTIONS)[number]['code'];

const taka = z.number().multipleOf(0.01).min(-1e10).max(1e10);

/** The answers of one follow-up, keyed by question; a key of no question is refused. */
export const followUpAnswersSchema = z.strictObject({
  business_started: z.boolean().optional(),
  current_income: taka.min(0).optional(),
  business_running: z.boolean().optional(),
  profit: taka.optional(),
  main_problem: z.string().trim().min(1).max(2000).optional(),
});
export type FollowUpAnswers = z.infer<typeof followUpAnswersSchema>;

/**
 * A follow-up evaluation as an official records it (contract `FollowUpRecord`): the project it
 * belongs to if any, how and on which day the official checked, the answers and a remark. Something
 * must be said: an answer or the remark. The client id makes a resent follow-up the same one.
 */
export const followUpRecordSchema = z
  .strictObject({
    clientUuid: z.uuid(),
    projectId: z.uuid().optional(),
    method: followUpMethod,
    evaluatedOn: z.iso.date(),
    answers: followUpAnswersSchema,
    remarks: z.string().trim().max(2000).optional(),
  })
  .refine((f) => Object.keys(f.answers).length > 0 || !!f.remarks, {
    path: ['answers'],
    message: 'validation.failed',
  });
export type FollowUpRecord = z.infer<typeof followUpRecordSchema>;

/** The follow-ups of a profile, newest first, by page number. */
export const followUpsQuerySchema = z.strictObject({
  ...pageQueryFields({ limit: 20, maxLimit: 50, maxPage: 500 }),
});
export type FollowUpsQuery = z.infer<typeof followUpsQuerySchema>;
