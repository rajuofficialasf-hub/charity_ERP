import { z } from 'zod';

/** The two exams of the dawah classes: the initial and the final. */
export const EXAM_TYPES = ['initial', 'final'] as const;
export const examType = z.enum(EXAM_TYPES);
export type ExamType = z.infer<typeof examType>;

/**
 * The beneficiary's result of an exam, as the দায়ী sends it (contract `ExamResultRecord`): the
 * type, the day it was held, a score of 0 to 100 if one was given, and pass or fail as the দায়ী
 * decides it (the score decides nothing by itself). Only the beneficiary sits the exams; the family
 * attends the classes. The client id makes a resent result the same result.
 */
export const examResultRequestSchema = z.strictObject({
  type: examType,
  heldOn: z.iso.date(),
  score: z.number().min(0).max(100).multipleOf(0.01).optional(),
  passed: z.boolean(),
  clientUuid: z.uuid(),
});
export type ExamResultRequest = z.infer<typeof examResultRequestSchema>;

/** What the latest final result is judged on. */
export interface ExamResultFacts {
  type: ExamType;
  heldOn: string;
  recordedAt: string;
  passed: boolean;
  projectId: string;
}

/**
 * The beneficiary's final result that decides, in one project: the final exam held last, and of
 * one day the one entered last. Another project's exams never decide. None before the person sat
 * a final exam there.
 */
export function latestFinal<T extends ExamResultFacts>(
  results: readonly T[],
  projectId: string,
): T | null {
  let latest: T | null = null;
  for (const r of results) {
    if (r.type !== 'final' || r.projectId !== projectId) continue;
    if (
      !latest ||
      r.heldOn > latest.heldOn ||
      (r.heldOn === latest.heldOn && r.recordedAt > latest.recordedAt)
    )
      latest = r;
  }
  return latest;
}
