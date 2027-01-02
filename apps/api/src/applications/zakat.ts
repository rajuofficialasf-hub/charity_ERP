import type { Answer, FormDefinition } from '@css/shared/forms';
import { ZAKAT_TOTAL_KEYS, zakatDecisionValue, zakatProposal } from '@css/shared';
import { z } from 'zod';
import { fieldsOf } from './answers.js';
import type { ApplicationZakat } from './view.js';

/** The nisab an assessment is measured against: the version and its value. */
export type ZakatNisab = NonNullable<ApplicationZakat['nisab']>;
/** The assessment as the application holds it, before the reader's own right to decide. */
export type ZakatAssessment = Omit<ApplicationZakat, 'mayDecide'>;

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

// eslint-disable-next-line security/detect-unsafe-regex -- one optional group, no nesting: linear
const AMOUNT = /^-?\d+(\.\d{1,2})?$/;
const storedAmount = z.object({
  v: z.union([z.number().finite(), z.string().trim().regex(AMOUNT)]),
});

const amountOf = (answers: readonly Answer[], key: string): string | null => {
  const answer = answers.find((a) => a.fieldKey === key && (a.repeatIndex ?? 0) === 0);
  const parsed = storedAmount.safeParse(answer?.value);
  return parsed.success ? Number(parsed.data.v).toFixed(2) : null;
};

/** Whether an edit moved any of the three totals the আলেম decided on. */
export function zakatTotalsMoved(before: readonly Answer[], after: readonly Answer[]): boolean {
  return Object.values(ZAKAT_TOTAL_KEYS).some(
    (key) => amountOf(before, key) !== amountOf(after, key),
  );
}

/**
 * The assessment of an application whose form carries the zakat totals, or that was decided:
 * the three totals from the answers the reader may see, the nisab the decision kept (or the one in
 * force while it is undecided, read only then), the system's proposal against that nisab, and the
 * decision with who made it and when. Null for an application with neither.
 */
export async function zakatView(
  row: ZakatRow,
  answers: readonly Answer[],
  inForce: () => Promise<ZakatNisab | null>,
): Promise<ZakatAssessment | null> {
  const totalAssets = amountOf(answers, ZAKAT_TOTAL_KEYS.totalAssets);
  const totalDebts = amountOf(answers, ZAKAT_TOTAL_KEYS.totalDebts);
  const netAssets = amountOf(answers, ZAKAT_TOTAL_KEYS.netAssets);
  const decision = zakatDecisionValue.nullable().parse(row.zakatDecision);
  if (!decision && totalAssets === null && totalDebts === null && netAssets === null) return null;
  const kept = row.nisabVersion
    ? {
        versionId: row.nisabVersion.id,
        value: row.nisabVersion.value.toFixed(2),
        effectiveFrom: row.nisabVersion.effectiveFrom.toISOString().slice(0, 10),
      }
    : null;
  const nisab = decision ? kept : await inForce();
  return {
    totalAssets,
    totalDebts,
    netAssets,
    nisab,
    proposal: zakatProposal(netAssets, nisab?.value),
    decision,
    decidedBy: row.zakatDecidedByRef
      ? { id: row.zakatDecidedByRef.id, name: row.zakatDecidedByRef.displayName }
      : null,
    decidedAt: row.zakatDecidedAt?.toISOString() ?? null,
    comment: row.zakatComment,
  };
}

const refersTo = (calculation: unknown, keys: ReadonlySet<string>): boolean => {
  const found: unknown[] = [calculation];
  while (found.length) {
    const node = found.pop();
    if (Array.isArray(node)) found.push(...node);
    else if (node && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      if (record.setting === 'nisab_value') return true;
      if (typeof record.field === 'string' && keys.has(record.field)) return true;
      found.push(...Object.values(record));
    }
  }
  return false;
};

/**
 * The calculated questions measured against the nisab, directly or through another calculated
 * question: their answer is the system's proposal, which only the office reads, so they are left
 * out of every other audience's answers.
 */
export function nisabQuestions(definition: FormDefinition): Set<string> {
  const calculated = fieldsOf(definition).filter((f) => f.calculation);
  const hidden = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const f of calculated)
      if (!hidden.has(f.fieldKey) && refersTo(f.calculation, hidden)) {
        hidden.add(f.fieldKey);
        grew = true;
      }
  }
  return hidden;
}
