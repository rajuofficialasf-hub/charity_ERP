/**
 * The stock account of a distribution project, per volunteer and for the whole project: what
 * was sent, received, given out, what remains, what was damaged or lost, and how many
 * applications went back to the waitlist for a shortage. Distributed is counted from the
 * distribution records and never typed; the API computes the cells and this module adds them up
 * and balances them, so the screens and the close guard read one rule.
 */
/** The item a dispatch and its movements count: whole packages, as the stock account reads them. */
export const PACKAGE_ITEM = 'package';

export interface StockAccount {
  sent: number;
  received: number;
  distributed: number;
  remaining: number;
  damaged: number;
  /** Applications sent back to the waitlist because the goods ran short: a count, not packages. */
  shortage: number;
}

export const EMPTY_STOCK_ACCOUNT: StockAccount = Object.freeze({
  sent: 0,
  received: 0,
  distributed: 0,
  remaining: 0,
  damaged: 0,
  shortage: 0,
});

export interface StockBalance {
  /** Sent less distributed, remaining and damaged: above zero when packages are unaccounted for. */
  difference: number;
  balanced: boolean;
}

/** Whether every package sent is accounted for as distributed, remaining or damaged. */
export function stockBalance(
  account: Pick<StockAccount, 'sent' | 'distributed' | 'remaining' | 'damaged'>,
): StockBalance {
  const difference = account.sent - account.distributed - account.remaining - account.damaged;
  return { difference, balanced: difference === 0 };
}

/**
 * The packages missing on arrival, which count as lost in transit in the damaged cell. A
 * receipt never names more than was sent, so the loss is never below zero.
 */
export function transitLoss(sent: number, received: number): number {
  return Math.max(0, sent - received);
}

/** The project's account: every cell of its volunteers' accounts added up. */
export function sumStockAccounts(accounts: readonly StockAccount[]): StockAccount {
  return accounts.reduce<StockAccount>(
    (total, a) => ({
      sent: total.sent + a.sent,
      received: total.received + a.received,
      distributed: total.distributed + a.distributed,
      remaining: total.remaining + a.remaining,
      damaged: total.damaged + a.damaged,
      shortage: total.shortage + a.shortage,
    }),
    { ...EMPTY_STOCK_ACCOUNT },
  );
}
