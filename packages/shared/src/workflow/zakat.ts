import { z } from 'zod';

/** The approving আলেম's decision on whether the person may receive zakat. */
export const zakatDecisionValue = z.enum(['eligible', 'not_eligible']);
export type ZakatDecisionValue = z.infer<typeof zakatDecisionValue>;

/**
 * The zakat decision of an application (contract `ZakatDecision`): eligible or not, with an
 * optional comment of at most 1,000 characters; an empty comment is kept as none.
 */
export const zakatDecisionSchema = z
  .strictObject({
    decision: zakatDecisionValue,
    comment: z.string().trim().max(1000).optional(),
  })
  .transform((body) => ({ decision: body.decision, comment: body.comment || null }));
export type ZakatDecision = z.input<typeof zakatDecisionSchema>;
/** The decision as the server takes it. */
export type ZakatDecisionBody = z.output<typeof zakatDecisionSchema>;

/** The form's questions that carry the zakat assessment's three totals. */
export const ZAKAT_TOTAL_KEYS = {
  totalAssets: 'zakat_total_assets',
  totalDebts: 'zakat_total_debts',
  netAssets: 'zakat_net_assets',
} as const;

/**
 * The system's proposal from the net assets and the nisab: a person whose net assets reach the
 * nisab owes zakat and may not receive it; below the nisab they may. Nothing is proposed while
 * either amount is missing. Amounts are compared in whole paisa, so no rounding of a decimal
 * decides the answer.
 */
export function zakatProposal(
  netAssets: string | number | null | undefined,
  nisabValue: string | null | undefined,
): ZakatDecisionValue | null {
  if (netAssets === null || netAssets === undefined || netAssets === '') return null;
  if (nisabValue === null || nisabValue === undefined || nisabValue === '') return null;
  const net = toPaisa(netAssets);
  const nisab = toPaisa(nisabValue);
  if (net === null || nisab === null) return null;
  return net >= nisab ? 'not_eligible' : 'eligible';
}

function toPaisa(amount: string | number): bigint | null {
  const text = typeof amount === 'number' ? amount.toFixed(2) : amount.trim();
  // eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions without nesting: linear
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const paisa = BigInt(match[2]!) * 100n + BigInt((match[3] ?? '0').padEnd(2, '0'));
  return match[1] ? -paisa : paisa;
}
