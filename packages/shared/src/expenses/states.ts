/**
 * The states of a volunteer's expense claim (docs/database/DATABASE_SCHEMA.md, "expense_claims"):
 * a draft is filled and sent; a sent claim is verified, sent back for correction or rejected; a
 * claim sent back is corrected and sent again; a verified claim is paid once.
 */
export const CLAIM_STATES = [
  'draft',
  'submitted',
  'returned',
  'verified',
  'paid',
  'rejected',
] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

/** What an official decides on a sent claim. */
export const CLAIM_DECISIONS = ['verify', 'return', 'reject'] as const;
export type ClaimDecision = (typeof CLAIM_DECISIONS)[number];

const DECIDED: ReadonlyMap<ClaimDecision, ClaimState> = new Map<ClaimDecision, ClaimState>([
  ['verify', 'verified'],
  ['return', 'returned'],
  ['reject', 'rejected'],
]);

export const isClaimState = (value: string): value is ClaimState =>
  (CLAIM_STATES as readonly string[]).includes(value);

/** The claimant changes the items of a draft or of a claim sent back, never of a sent one. */
export const claimEditable = (state: ClaimState): boolean =>
  state === 'draft' || state === 'returned';

/** The claimant sends a draft, or a claim sent back once it is corrected. */
export const claimSendable = claimEditable;

/**
 * The state a decision moves a claim to. A sent claim is decided; a claim sent back is only
 * rejected, and only while its project is closing, since its claimant can no longer send it again
 * and the close waits for it.
 */
export function decidedState(
  state: ClaimState,
  decision: ClaimDecision,
  projectClosing = false,
): ClaimState | null {
  if (state === 'submitted') return DECIDED.get(decision) ?? null;
  if (state === 'returned' && decision === 'reject' && projectClosing) return 'rejected';
  return null;
}

/** The states whose total stands in the Volunteer Expense Claimed bucket. */
export const CLAIMED_STATES: readonly ClaimState[] = ['submitted', 'verified', 'paid'];
