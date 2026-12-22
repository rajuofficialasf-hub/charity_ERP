import { z } from 'zod';

/** What the official who visited recommends: approve, reject, or come back again. */
export const VISIT_RECOMMENDATIONS = ['approve', 'reject', 'revisit'] as const;
export const visitRecommendation = z.enum(VISIT_RECOMMENDATIONS);
export type VisitRecommendation = z.infer<typeof visitRecommendation>;

/**
 * The field visit of an application under review (contract `VisitRecord`): what the official
 * found, up to 2,000 characters, and their recommendation. The client id makes a resent visit
 * the same visit.
 */
export const visitRecordSchema = z.strictObject({
  clientUuid: z.uuid(),
  comment: z.string().trim().min(1).max(2000),
  recommendation: visitRecommendation,
});
export type VisitRecord = z.infer<typeof visitRecordSchema>;

/** The office's request for another visit (contract `RevisitRequest`): what to look at again. */
export const revisitRequestSchema = z.strictObject({
  comment: z.string().trim().min(1).max(2000),
});
export type RevisitRequest = z.infer<typeof revisitRequestSchema>;
