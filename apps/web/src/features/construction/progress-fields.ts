import { PROGRESS_LIMITS, PROGRESS_OUTCOMES } from '@css/shared/construction';
import { ISSUE_LIMITS } from '@css/shared/issues';
import { z } from 'zod';

const FIELDS = z.object({
  outcome: z.enum(PROGRESS_OUTCOMES),
  on: z.iso.date(),
  comment: z.string().trim().max(PROGRESS_LIMITS.comment),
  typeCode: z.string(),
  description: z.string().trim().max(ISSUE_LIMITS.description),
});
/** A stuck stage tells its problem, unless an earlier one still waits for its solution. */
const FIELDS_WITH_PROBLEM = FIELDS.superRefine((values, ctx) => {
  if (values.outcome !== 'blocked') return;
  for (const field of ['typeCode', 'description'] as const)
    // eslint-disable-next-line security/detect-object-injection -- one of the two names above
    if (!values[field])
      ctx.addIssue({ code: 'custom', path: [field], message: 'validation.required' });
});

/** What a person fills in for one update of a house. */
export type ProgressValues = z.infer<typeof FIELDS>;

export const progressFields = (needsProblem: boolean) =>
  needsProblem ? FIELDS_WITH_PROBLEM : FIELDS;

export const emptyProgress = (on: string): ProgressValues => ({
  outcome: 'in_progress',
  on,
  comment: '',
  typeCode: '',
  description: '',
});

/** The parts of the update the fields give: the comment and the problem only where there is one. */
export const progressWords = (values: ProgressValues, tellsProblem: boolean) => ({
  ...(values.comment.trim() ? { comment: values.comment.trim() } : {}),
  ...(tellsProblem
    ? { issue: { typeCode: values.typeCode, description: values.description.trim() } }
    : {}),
});
