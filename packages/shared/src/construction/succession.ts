import { z } from 'zod';
import { REPORTED_STATUSES } from '../distribution/outcomes.js';

/** What becomes of a house whose owner died or moved away: a family member gets it, or it ends. */
export const SUCCESSION_OUTCOMES = ['family_member', 'not_built'] as const;
export type SuccessionOutcome = (typeof SUCCESSION_OUTCOMES)[number];

/** The relations that name no one else of the owner's family, so nobody receives a house by them. */
export const NO_RECEIVER_RELATIONS: readonly string[] = ['self', 'non_relative'];

export const SUCCESSION_LIMITS = { name: 120, reason: 1000 } as const;

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * The decision on a house whose owner died or moved away (contract `HouseSuccessionRequest`): the
 * member of the family who receives it, chosen from the profile's list or written by name and
 * relation where the list does not hold them, or the house closed as not built.
 */
export const successionSchema = z
  .strictObject({
    /** What happened to the person the house was for. */
    status: z.enum(REPORTED_STATUSES),
    outcome: z.enum(SUCCESSION_OUTCOMES),
    /** The receiver, when the profile's family list holds them. */
    familyMemberId: z.uuid().optional(),
    /** The receiver the list does not hold: their name and their relation to the owner. */
    name: text(SUCCESSION_LIMITS.name).optional(),
    relationshipCode: z.string().min(1).max(64).optional(),
    reason: text(SUCCESSION_LIMITS.reason),
  })
  .superRefine((decision, ctx) => {
    const refuse = (path: 'familyMemberId' | 'name' | 'relationshipCode', message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    const { familyMemberId, name, relationshipCode } = decision;
    if (decision.outcome === 'not_built' || familyMemberId !== undefined) {
      // a house nobody receives names nobody, and a listed member has their name from the list
      if (decision.outcome === 'not_built' && familyMemberId !== undefined)
        refuse('familyMemberId', 'validation.unknown_parameter');
      if (name !== undefined) refuse('name', 'validation.unknown_parameter');
      if (relationshipCode !== undefined)
        refuse('relationshipCode', 'validation.unknown_parameter');
      return;
    }
    if (name === undefined) refuse('name', 'validation.required');
    if (relationshipCode === undefined) refuse('relationshipCode', 'validation.required');
  });
export type SuccessionBody = z.infer<typeof successionSchema>;
