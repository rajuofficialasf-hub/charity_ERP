import { post, syncBudget, syncClaimed } from '../../../src/services/budget-ledger.js';
import { SEED_AT, type SeedContext, seedId } from '../../context.js';
import { SYSTEM_ACTOR_ID } from '../base/index.js';

/**
 * The money of the demo iftar session (docs/testing/DEMO_ACCOUNTS.md): its one fund, its budget
 * allocated and its approvals counted in the ledger, and the expense claims of its distributing
 * volunteer in each state, the paid one with its bKash payment.
 */
export interface DemoClaim {
  key: string;
  status: 'draft' | 'submitted' | 'returned' | 'verified' | 'paid' | 'rejected';
  items: { category: string; amount: string; description: string; verified?: string }[];
  /** The official who decided it, as a demo staff key. */
  decidedBy?: string;
  /** Why it was sent back or rejected, or why an item was allowed less. */
  reason?: string;
}

export const DEMO_FUND = { source: 'sadaqah', amount: '900000.00' } as const;

export const DEMO_CLAIMS: readonly DemoClaim[] = [
  {
    key: 'draft',
    status: 'draft',
    items: [{ category: 'decoration', amount: '400', description: 'প্যান্ডেলের কাপড়' }],
  },
  {
    key: 'submitted',
    status: 'submitted',
    items: [
      { category: 'vehicle_hire', amount: '600', description: 'ভ্যান ভাড়া, গুদাম থেকে মাঠে' },
      { category: 'food', amount: '250', description: 'স্বেচ্ছাসেবকদের দুপুরের খাবার' },
    ],
  },
  {
    key: 'returned',
    status: 'returned',
    items: [{ category: 'photocopy', amount: '120', description: 'তালিকার ফটোকপি' }],
    decidedBy: 'executive',
    reason: 'ভাউচারের ছবি পড়া যাচ্ছে না, নতুন ছবি দিন',
  },
  {
    key: 'verified',
    status: 'verified',
    items: [
      { category: 'banner', amount: '450', description: 'বিতরণের ব্যানার', verified: '450' },
      { category: 'vehicle_hire', amount: '300', description: 'রিকশা ভাড়া', verified: '250' },
    ],
    decidedBy: 'executive',
    reason: 'রসিদে 250 টাকা লেখা',
  },
  {
    key: 'paid',
    status: 'paid',
    items: [
      { category: 'food', amount: '300', description: 'ইফতারের পানি ও খেজুর', verified: '300' },
      { category: 'photocopy', amount: '80', description: 'টোকেন ছাপা', verified: '80' },
    ],
    decidedBy: 'executive',
  },
  {
    key: 'rejected',
    status: 'rejected',
    items: [{ category: 'decoration', amount: '1500', description: 'বাড়ির জন্য কেনাকাটা' }],
    decidedBy: 'rpm_dhaka',
    reason: 'এই খরচ প্রকল্পের কাজে নয়',
  },
];

/** The bKash payment of the paid claim, recorded by the Dhaka RPM. */
export const DEMO_PAYMENT = {
  claim: 'paid',
  methodCode: 'bkash',
  transactionId: 'BKDEMO26001',
  recordedBy: 'rpm_dhaka',
} as const;

const sum = (amounts: readonly string[]) =>
  amounts.reduce((total, a) => total + Number(a), 0).toFixed(2);

/**
 * Writes the iftar session's money. A claim, its items and the payment are written once: a dev
 * database keeps what was done with them since. The ledger is brought to what the rows say with
 * the services' own reconciliation, which writes only a difference, so a second run writes nothing.
 */
export async function seedIftarMoney(
  ctx: SeedContext,
  projectId: string,
  volunteer: number,
): Promise<void> {
  const userId = (key: string) => seedId(`user:${key}`);
  const actor = ctx.actorId ?? SYSTEM_ACTOR_ID;
  await ctx.upsert(
    'fund_sources',
    { id: seedId('fund-source:IFT'), project_id: projectId, ...DEMO_FUND, ...ctx.audit() },
    { insertOnly: ['source', 'amount'] },
  );
  await syncBudget(ctx.db, projectId, actor);

  const claimant = userId(`volunteer_${volunteer}`);
  const paidOn = SEED_AT.slice(0, 10);
  for (const claim of DEMO_CLAIMS) {
    const claimId = seedId(`expense-claim:IFT:${volunteer}:${claim.key}`);
    const sent = claim.status !== 'draft';
    const verified = claim.status === 'verified' || claim.status === 'paid';
    const decider = claim.decidedBy ? userId(claim.decidedBy) : null;
    const written = await ctx.upsert(
      'expense_claims',
      {
        id: claimId,
        project_id: projectId,
        volunteer_id: seedId(`volunteer:${volunteer}`),
        status: claim.status,
        total: sum(claim.items.map((i) => i.amount)),
        submitted_at: sent ? SEED_AT : null,
        decided_by: decider,
        decided_at: decider ? SEED_AT : null,
        verified_by: verified ? decider : null,
        verified_at: verified ? SEED_AT : null,
        verified_total: verified ? sum(claim.items.map((i) => i.verified ?? i.amount)) : null,
        returned_reason: claim.status === 'returned' ? claim.reason : null,
        rejected_reason: claim.status === 'rejected' ? claim.reason : null,
        created_by: claimant,
        updated_by: decider ?? claimant,
      },
      {
        insertOnly: [
          'status',
          'total',
          'submitted_at',
          'decided_by',
          'decided_at',
          'verified_by',
          'verified_at',
          'verified_total',
          'returned_reason',
          'rejected_reason',
          'updated_by',
        ],
      },
    );
    if (written === 'inserted')
      for (const [n, item] of claim.items.entries()) {
        const allowedLess = item.verified !== undefined && item.verified !== item.amount;
        await ctx.upsert('expense_items', {
          id: seedId(`expense-item:IFT:${volunteer}:${claim.key}:${n}`),
          expense_claim_id: claimId,
          category_code: item.category,
          amount: item.amount,
          description: item.description,
          verified_amount: verified ? (item.verified ?? item.amount) : null,
          verified_reason: allowedLess ? (claim.reason ?? null) : null,
          created_by: claimant,
          updated_by: decider ?? claimant,
        });
      }
    await syncClaimed(ctx.db, claimId, decider ?? claimant);

    if (claim.key === DEMO_PAYMENT.claim) {
      const paymentId = seedId(`payment:IFT:${volunteer}:${claim.key}`);
      const amount = sum(claim.items.map((i) => i.verified ?? i.amount));
      const recorder = userId(DEMO_PAYMENT.recordedBy);
      const paid = await ctx.upsert(
        'payments',
        {
          id: paymentId,
          project_id: projectId,
          expense_claim_id: claimId,
          type: 'volunteer_reimbursement',
          paid_on: paidOn,
          amount,
          method_code: DEMO_PAYMENT.methodCode,
          transaction_id: DEMO_PAYMENT.transactionId,
          recorded_by: recorder,
          created_by: recorder,
          updated_by: recorder,
        },
        { insertOnly: ['paid_on', 'amount', 'method_code', 'transaction_id', 'updated_by'] },
      );
      if (paid === 'inserted')
        await post(
          ctx.db,
          [
            {
              projectId,
              bucket: 'expense_paid',
              amount,
              referenceType: 'payment',
              referenceId: paymentId,
            },
          ],
          recorder,
        );
    }
  }
}
