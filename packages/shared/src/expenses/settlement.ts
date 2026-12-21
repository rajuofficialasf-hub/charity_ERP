import { z } from 'zod';
import { fromPaisa, sumPaisa } from '../projects/budget.js';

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
