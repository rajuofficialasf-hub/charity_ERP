import { componentSettingsSchemas } from '../jsonb/component-settings.js';
import { isAmount, toPaisa } from '../projects/budget.js';

/** What a cash donor sent the money for, as the form's choice reads. */
export const DONOR_PURPOSES = ['cow_share', 'whole_cow', 'goat'] as const;
export type DonorPurpose = (typeof DONOR_PURPOSES)[number];

/** A cow has seven shares; a goat is one whole animal. */
export const COW_SHARES = 7;
/** A volunteer holds at most this many goats at a time, beside any number of cows. */
export const GOATS_PER_VOLUNTEER = 4;
/** The most shares or goats one donor row may carry. */
export const MAX_DONOR_COUNT = 700;

/** The session's prices as amount strings ("14000.00"); null when the PM has not set one. */
export interface SessionPrices {
  cowShare: string | null;
  goat: string | null;
}

/** The prices the PM set on the session's donors and animals component, read from its settings. */
export function sessionPricesOf(settings: unknown): SessionPrices {
  const parsed = componentSettingsSchemas.donors_animals.safeParse(settings ?? {});
  return {
    cowShare: parsed.success ? (parsed.data.cow_share_price ?? null) : null,
    goat: parsed.success ? (parsed.data.goat_price ?? null) : null,
  };
}

export interface CountInput {
  amount: string | null;
  purpose: DonorPurpose | null;
  /** The counts written in the sheet or the form; null for an empty cell. */
  cowShares: number | null;
  goats: number | null;
}

export interface Counts {
  cowShares: number;
  goats: number;
  /** True when the counts came from the amount, not from the sheet. */
  proposed: boolean;
  /** True when the amount does not match the counts at the session's prices. */
  mismatch: boolean;
  /** True when nothing could be read or proposed: an official has to give the counts. */
  needsCount: boolean;
}

function priceOf(price: string | null): bigint | null {
  if (price === null || !isAmount(price)) return null;
  const paisa = toPaisa(price);
  return paisa > 0n ? paisa : null;
}

/** How many of one price the amount is exactly, or null when it is not a whole number of them. */
function wholeTimes(amount: bigint, price: bigint | null): number | null {
  if (price === null || amount <= 0n || amount % price !== 0n) return null;
  const times = amount / price;
  return times <= BigInt(MAX_DONOR_COUNT) ? Number(times) : null;
}

function differs(amount: bigint | null, cowShares: number, goats: number, prices: SessionPrices) {
  const share = priceOf(prices.cowShare);
  const goat = priceOf(prices.goat);
  if (amount === null) return false;
  if ((cowShares > 0 && share === null) || (goats > 0 && goat === null)) return false;
  const expected = BigInt(cowShares) * (share ?? 0n) + BigInt(goats) * (goat ?? 0n);
  return expected !== amount;
}

/**
 * A donor's counts: those written in the sheet are taken as written; an empty or zero count is
 * proposed from the amount and the purpose at the session's prices (a whole cow is seven shares);
 * a mismatch between the amount and the counts is a warning, never a refusal.
 */
export function donorCounts(input: CountInput, prices: SessionPrices): Counts {
  const amount = input.amount !== null && isAmount(input.amount) ? toPaisa(input.amount) : null;
  const written = (input.cowShares ?? 0) > 0 || (input.goats ?? 0) > 0;
  if (written) {
    const cowShares = input.cowShares ?? 0;
    const goats = input.goats ?? 0;
    return {
      cowShares,
      goats,
      proposed: false,
      mismatch: differs(amount, cowShares, goats, prices),
      needsCount: false,
    };
  }
  const none: Counts = {
    cowShares: 0,
    goats: 0,
    proposed: false,
    mismatch: false,
    needsCount: true,
  };
  if (input.purpose === 'whole_cow') {
    return {
      cowShares: COW_SHARES,
      goats: 0,
      proposed: true,
      mismatch: differs(amount, COW_SHARES, 0, prices),
      needsCount: false,
    };
  }
  if (amount === null) return none;
  const shares = wholeTimes(amount, priceOf(prices.cowShare));
  const goats = wholeTimes(amount, priceOf(prices.goat));
  const proposal = (cowShares: number, goats: number): Counts => ({
    cowShares,
    goats,
    proposed: true,
    mismatch: false,
    needsCount: false,
  });
  if (input.purpose === 'cow_share') return shares === null ? none : proposal(shares, 0);
  if (input.purpose === 'goat') return goats === null ? none : proposal(0, goats);
  // no purpose (the SSL sheet): only when exactly one price fits
  if (shares !== null && goats === null) return proposal(shares, 0);
  if (goats !== null && shares === null) return proposal(0, goats);
  return none;
}
