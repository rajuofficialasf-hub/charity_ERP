import { z } from 'zod';
import { fromPaisa, sumPaisa, toPaisa } from '../projects/budget.js';

/** Work paid ahead that stopped, closed as not installed (contract `NotInstalled`): why, in words. */
export const notInstalledSchema = z.strictObject({
  reason: z.string().trim().min(1).max(2000),
});
export type NotInstalledBody = z.infer<typeof notInstalledSchema>;

/** What settling the advances of an application comes to, each amount in taka with two decimals. */
export interface AdvanceSettlement {
  /** Every advance sent for the application. */
  advances: string;
  /** Its verified vouchers; one sent back is not among them. */
  verified: string;
  /** What was spent: the verified vouchers. */
  actualExpense: string;
  /** What returns to the office: the advances less what was spent. */
  returned: string;
  /**
   * What is still to send before the application can be settled: what the verified vouchers pass
   * the advances by. While it is above zero nothing is settled, so that the advances always come
   * to what was spent plus what returns.
   */
  short: string;
}

/** What of the returned money came back, and what is still out. */
export interface ReturnedMoney {
  returned: string;
  received: string;
  outstanding: string;
}

/**
 * The returned money against the records of what came back (a cancelled record is left out by
 * the caller): what is still out is never below nothing.
 */
export function returnedMoney(returned: string, received: readonly string[]): ReturnedMoney {
  const due = toPaisa(returned);
  const back = sumPaisa(received);
  return {
    returned: fromPaisa(due),
    received: fromPaisa(back),
    outstanding: fromPaisa(due > back ? due - back : 0n),
  };
}

/** Settles the advances of an application against its verified vouchers. */
export function settleAdvances(
  advances: readonly string[],
  verifiedVouchers: readonly string[],
): AdvanceSettlement {
  const sent = sumPaisa(advances);
  const spent = sumPaisa(verifiedVouchers);
  return {
    advances: fromPaisa(sent),
    verified: fromPaisa(spent),
    actualExpense: fromPaisa(spent),
    returned: fromPaisa(spent > sent ? 0n : sent - spent),
    short: fromPaisa(spent > sent ? spent - sent : 0n),
  };
}
