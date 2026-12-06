import type { ClaimDecision } from '@css/shared/expenses';
import type { Bilingual } from '@css/shared/i18n';
import type { Tx } from '../core/prisma.service.js';
import type { RecipientRule } from './recipients.js';
import type { NotificationService } from './service.js';

const DECIDED_KEYS: ReadonlyMap<ClaimDecision, string> = new Map<ClaimDecision, string>([
  ['verify', 'expense_claim_verified'],
  ['return', 'expense_claim_returned'],
  ['reject', 'expense_claim_rejected'],
]);

/**
 * The events of a volunteer's expense claims (docs/architecture/NOTIFICATIONS.md, money), published
 * inside the transaction of the write. Entries name the project and link to the claim, never a
 * person or an amount.
 */
export class ExpenseEvents {
  constructor(private readonly notifications: NotificationService) {}

  private async project(tx: Tx, projectId: string) {
    const p = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { nameBn: true, nameEn: true, program: { select: { pmUserId: true } } },
    });
    const name: Bilingual = { bn: p.nameBn, en: p.nameEn };
    return { name, pm: p.program.pmUserId };
  }

  /**
   * A claim sent to the office: the RPMs and Project Executives of the claimant's area of the
   * project, else the PM of the program, so no claim waits unheard.
   */
  async claimSubmitted(
    tx: Tx,
    claimId: string,
    projectId: string,
    regionLocationId: string,
    actorId: string,
  ): Promise<void> {
    const { name, pm } = await this.project(tx, projectId);
    const groups: RecipientRule[][] = [
      [{ project: { projectId, rpms: true, executives: true, regionLocationId } }],
    ];
    if (pm) groups.push([{ user: pm }]);
    await this.notifications.publish(tx, {
      key: 'expense_claim_submitted',
      recipients: [{ firstOf: groups }],
      params: { project_name: name, projectId, claimId },
      about: claimId,
      actorId,
    });
  }

  /**
   * A claim's payment recorded: the claimant, who reads it on the own claim, and the Finance Team,
   * who keep the accounts, with a notice of their own that links to the claim in the office.
   */
  async claimPaid(
    tx: Tx,
    claimId: string,
    projectId: string,
    claimantUserId: string,
    actorId: string,
  ): Promise<void> {
    const { name } = await this.project(tx, projectId);
    await this.notifications.publish(tx, {
      key: 'expense_claim_paid',
      recipients: [{ user: claimantUserId }],
      params: { project_name: name, projectId, claimId },
      about: claimId,
      actorId,
    });
    await this.notifications.publish(tx, {
      key: 'expense_claim_paid_office',
      recipients: [{ roles: ['finance_team'] }],
      params: { project_name: name, projectId, claimId },
      about: claimId,
      actorId,
    });
  }

  /** The office's decision on a claim: the claimant alone, who reads the reason on the claim. */
  async claimDecided(
    tx: Tx,
    claimId: string,
    projectId: string,
    claimantUserId: string,
    decision: ClaimDecision,
    actorId: string,
  ): Promise<void> {
    const { name } = await this.project(tx, projectId);
    await this.notifications.publish(tx, {
      key: DECIDED_KEYS.get(decision)!,
      recipients: [{ user: claimantUserId }],
      params: { project_name: name, projectId, claimId },
      about: claimId,
      actorId,
    });
  }
}
