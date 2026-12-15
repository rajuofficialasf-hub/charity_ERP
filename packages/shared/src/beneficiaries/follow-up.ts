import { z } from 'zod';
import { pageQueryFields } from '../paging.js';

/**
 * How an official checked on the beneficiary. Only the follow-ups recorded while the form asked it
 * have one.
 */
export const FOLLOW_UP_METHODS = ['visit', 'phone'] as const;
export const followUpMethod = z.enum(FOLLOW_UP_METHODS);
export type FollowUpMethod = z.infer<typeof followUpMethod>;

/** The kinds of answer a follow-up question takes. */
export type FollowUpAnswerType = 'yes_no' | 'taka' | 'text';

/**
 * The questions the first follow-ups answered, in their order: whether the business started, the
 * monthly income, whether it still ran, the monthly profit (a loss below zero) and the main
 * problem. A follow-up no longer asks them; they name the answers of the earlier ones.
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

/** The answers of an earlier follow-up, keyed by question. */
export const followUpAnswersSchema = z.strictObject({
  business_started: z.boolean().optional(),
  current_income: taka.min(0).optional(),
  business_running: z.boolean().optional(),
  profit: taka.optional(),
  main_problem: z.string().trim().min(1).max(2000).optional(),
});
export type FollowUpAnswers = z.infer<typeof followUpAnswersSchema>;

/**
 * A follow-up as an official records it (contract `FollowUpRecord`): what they found, in words. Who
 * wrote it, the day and the project are the server's to set. The client id makes a resent follow-up
 * the same one.
 */
export const followUpRecordSchema = z.strictObject({
  clientUuid: z.uuid(),
  remarks: z.string().trim().min(1).max(2000),
});
export type FollowUpRecord = z.infer<typeof followUpRecordSchema>;

/** The follow-ups of a profile, newest first, by page number. */
export const followUpsQuerySchema = z.strictObject({
  ...pageQueryFields({ limit: 20, maxLimit: 50, maxPage: 500 }),
});
export type FollowUpsQuery = z.infer<typeof followUpsQuerySchema>;
