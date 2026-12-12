import { z } from 'zod';

/** The volunteer types that teach a family: the Local দায়ী and the দাঈ-স্বেচ্ছাসেবক (both). */
export const DAEE_VOLUNTEER_TYPES = ['local_daee', 'both'] as const;

/**
 * The দায়ী an approved application's family is given (contract `DaeeAssignRequest`): the user
 * of a দায়ী volunteer working on the project.
 */
export const daeeAssignSchema = z.strictObject({ volunteerUserId: z.uuid() });
export type DaeeAssignBody = z.infer<typeof daeeAssignSchema>;

/**
 * Whether a দায়ী of this gender may teach a beneficiary of that gender: a woman is taught only by
 * a woman, so a female beneficiary takes only a দায়ী whose profile says female (one with no
 * gender yet is not one); anyone else takes a দায়ী of either gender.
 */
export function daeeGenderAllowed(
  beneficiaryGender: string | null,
  daeeGender: string | null,
): boolean {
  return beneficiaryGender !== 'female' || daeeGender === 'female';
}
