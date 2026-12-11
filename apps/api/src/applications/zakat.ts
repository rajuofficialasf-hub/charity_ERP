import type { Answer, FormDefinition } from '@css/shared/forms';
import { ZAKAT_TOTAL_KEYS, type ZakatDecisionValue, zakatProposal } from '@css/shared';
import { fieldsOf } from './answers.js';

/** The nisab an assessment is measured against: the version and its value. */
export interface ZakatNisab {
  versionId: string;
  value: string;
  effectiveFrom: string;
}

/** The zakat assessment as the office reads it (contract `ApplicationZakat`). */
export interface ZakatView {
  totalAssets: string | null;
  totalDebts: string | null;
  netAssets: string | null;
  /** The nisab the decision kept, or the one in force while undecided; null before any is set. */
  nisab: ZakatNisab | null;
  proposal: ZakatDecisionValue | null;
  decision: ZakatDecisionValue | null;
  decidedBy: { id: string; name: string } | null;
  decidedAt: string | null;
  comment: string | null;
}

/** What the application row says about its decision. */
export interface ZakatRow {
  nisabVersion: {
    id: string;
    value: { toFixed(digits: number): string };
    effectiveFrom: Date;
  } | null;
  zakatDecision: string | null;
  zakatDecidedByRef: { id: string; displayName: string } | null;
  zakatDecidedAt: Date | null;
  zakatComment: string | null;
}

const amountOf = (answers: readonly Answer[], key: string): string | null => {
  const answer = answers.find((a) => a.fieldKey === key && (a.repeatIndex ?? 0) === 0);
  const value = (answer?.value as { v?: unknown } | undefined)?.v;
  if (typeof value === 'number' && Number.isFinite(value)) return value.toFixed(2);
  // eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions without nesting: linear
  if (typeof value === 'string' && /^-?\d+(\.\d{1,2})?$/.test(value.trim()))
    return Number(value).toFixed(2);
  return null;
};

/**
 * The assessment of an application whose form carries the zakat totals, or that was decided:
 * the three totals from the answers, the nisab the decision kept (or the one in force while it is
 * undecided), the system's proposal against that nisab, and the decision with who made it and
 * when. Null for an application with neither.
 */
export function zakatView(
  row: ZakatRow,
  answers: readonly Answer[],
  inForce: ZakatNisab | null,
): ZakatView | null {
  const totalAssets = amountOf(answers, ZAKAT_TOTAL_KEYS.totalAssets);
  const totalDebts = amountOf(answers, ZAKAT_TOTAL_KEYS.totalDebts);
  const netAssets = amountOf(answers, ZAKAT_TOTAL_KEYS.netAssets);
  const decided = row.zakatDecision !== null;
  if (!decided && totalAssets === null && totalDebts === null && netAssets === null) return null;
  const nisab =
    decided && row.nisabVersion
      ? {
          versionId: row.nisabVersion.id,
          value: row.nisabVersion.value.toFixed(2),
          effectiveFrom: row.nisabVersion.effectiveFrom.toISOString().slice(0, 10),
        }
      : decided
        ? null
        : inForce;
  return {
    totalAssets,
    totalDebts,
    netAssets,
    nisab,
    proposal: zakatProposal(netAssets, nisab?.value),
    decision: row.zakatDecision as ZakatDecisionValue | null,
    decidedBy: row.zakatDecidedByRef
      ? { id: row.zakatDecidedByRef.id, name: row.zakatDecidedByRef.displayName }
      : null,
    decidedAt: row.zakatDecidedAt?.toISOString() ?? null,
    comment: row.zakatComment,
  };
}

/**
 * The calculated questions measured against the nisab: their answer is the system's proposal,
 * which only the office reads, so they are left out of every other audience's answers.
 */
export function nisabQuestions(definition: FormDefinition): Set<string> {
  return new Set(
    fieldsOf(definition)
      .filter((f) => f.calculation && JSON.stringify(f.calculation).includes('"nisab_value"'))
      .map((f) => f.fieldKey),
  );
}
