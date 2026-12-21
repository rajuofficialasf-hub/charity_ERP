import { z } from 'zod';
import { code64 } from '../jsonb/common.js';
import { isAmount, toPaisa } from '../projects/budget.js';
import { money } from '../projects/requests.js';

// The request shapes of a volunteer's expense claims: one definition for the API and the
// screens' forms. Messages are keys of the errors catalogue.

const reason = z.string().trim().min(1).max(500);
/** At most this many items on one claim. */
export const MAX_CLAIM_ITEMS = 50;
/** An amount above zero; one refused by its form is not compared, so nothing throws on it. */
const positive = money.refine((a) => !isAmount(a) || toPaisa(a) > 0n, 'validation.amount_positive');

/**
 * One item of a claim: its category from the project's list, its amount, and its voucher photo;
 * an item without a voucher says in its description why there is none.
 */
export const claimItemSchema = z
  .strictObject({
    categoryCode: code64,
    amount: positive,
    description: z.string().trim().min(1).max(500).optional(),
    voucherFileId: z.uuid().optional(),
  })
  .refine((i) => i.voucherFileId !== undefined || i.description !== undefined, {
    message: 'validation.voucher_or_description',
    path: ['description'],
  });
export type ClaimItem = z.infer<typeof claimItemSchema>;

/** The items of a claim, replaced as a whole while the claim is a draft or sent back. */
export const claimItemsSchema = z.strictObject({
  items: z.array(claimItemSchema).max(MAX_CLAIM_ITEMS),
});
export type ClaimItems = z.infer<typeof claimItemsSchema>;

/**
 * An item of a new claim: a voucher is uploaded onto a claim that exists, so an item given at the
 * start carries its description, and its voucher comes with a later change of the items.
 */
export const newClaimItemSchema = z.strictObject({
  categoryCode: code64,
  amount: positive,
  description: z.string().trim().min(1).max(500),
});

/** A new claim: a draft, with its items when they are known already. */
export const claimCreateSchema = z.strictObject({
  items: z.array(newClaimItemSchema).max(MAX_CLAIM_ITEMS).optional(),
});
export type ClaimCreate = z.infer<typeof claimCreateSchema>;

/** The amount the verifier allows for one item, with the reason when it is lowered. */
export const verifiedItemSchema = z.strictObject({
  itemId: z.uuid(),
  verifiedAmount: money,
  reason: reason.optional(),
});
export type VerifiedItem = z.infer<typeof verifiedItemSchema>;

/**
 * An official's decision on a sent claim: a verification with an amount for every item (each one
 * at most what was claimed, a lowered one with its reason), or a send-back or rejection with its
 * reason.
 */
export const claimDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('verify'),
    items: z.array(verifiedItemSchema).min(1).max(MAX_CLAIM_ITEMS),
  }),
  z.strictObject({ decision: z.literal('return'), reason }),
  z.strictObject({ decision: z.literal('reject'), reason }),
]);
export type ClaimDecisionBody = z.infer<typeof claimDecisionSchema>;

/** A problem with the verified amounts, as an errors catalogue key and the item it names. */
export interface VerifiedProblem {
  itemId: string;
  code:
    | 'validation.item_missing'
    | 'validation.item_unknown'
    | 'validation.not_above_claimed'
    | 'validation.lowered_needs_reason';
}

/**
 * Checks the verified amounts against the claimed items and answers the verified total in paisa:
 * every item has one amount, none above what was claimed, a lowered one with its reason.
 */
export function verifiedTotal(
  claimed: readonly { id: string; amount: string }[],
  verified: readonly VerifiedItem[],
): { total: bigint; problems: VerifiedProblem[] } {
  const problems: VerifiedProblem[] = [];
  const known = new Set(claimed.map((c) => c.id));
  const byId = new Map<string, VerifiedItem>();
  // an amount for an item the claim does not hold, or a second one for the same item
  for (const v of verified)
    if (!known.has(v.itemId) || byId.has(v.itemId))
      problems.push({ itemId: v.itemId, code: 'validation.item_unknown' });
    else byId.set(v.itemId, v);
  let total = 0n;
  for (const item of claimed) {
    const v = byId.get(item.id);
    if (!v || !isAmount(v.verifiedAmount)) {
      problems.push({ itemId: item.id, code: 'validation.item_missing' });
      continue;
    }
    const allowed = toPaisa(v.verifiedAmount);
    const asked = toPaisa(item.amount);
    if (allowed > asked) problems.push({ itemId: item.id, code: 'validation.not_above_claimed' });
    else if (allowed < asked && !v.reason)
      problems.push({ itemId: item.id, code: 'validation.lowered_needs_reason' });
    total += allowed;
  }
  return { total, problems };
}
