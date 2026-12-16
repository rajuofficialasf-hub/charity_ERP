import type { Clock } from '../core/clock.js';
import type { Tx } from '../core/prisma.service.js';
import type { AlertsService } from '../services/alerts.js';
import { postFixedCost } from '../services/distribution-ledger.js';
import { lockHousePhotos } from './construction-state.js';
import type { SideEffect, SideEffectRunner } from '../workflow/effects.js';
import type { ScoringService } from './scoring.js';

const ALERT = 'alert.raise:';

/**
 * The effects of a move that write rows of their own, run inside the move's transaction: the
 * score (computed, or frozen at a decision), the waitlist's time, which orders the pull among
 * applications of the same score, a monitoring alert about the application's project, the fixed
 * cost of a distribution or a house in the budget's spent bucket, and the lock of a house's photos.
 */
export class WorkflowSideEffects implements SideEffectRunner {
  constructor(
    private readonly scoring: ScoringService,
    private readonly clock: Clock,
    private readonly alerts: AlertsService,
  ) {}

  async run(tx: Tx, effect: SideEffect, applicationId: string, actor: string): Promise<void> {
    if (effect.startsWith(ALERT)) {
      await this.alerts.raiseForApplication(tx, effect.slice(ALERT.length), applicationId, actor);
      return;
    }
    switch (effect) {
      case 'score.compute':
      case 'score.snapshot':
        await this.scoring.run(tx, effect, applicationId, actor);
        return;
      case 'waitlist.enqueue':
        await tx.application.update({
          where: { id: applicationId },
          data: { waitlistedAt: this.clock.now() },
        });
        return;
      case 'waitlist.dequeue':
        await tx.application.update({ where: { id: applicationId }, data: { waitlistedAt: null } });
        return;
      case 'ledger.post:spent':
        await postFixedCost(tx, applicationId, actor);
        return;
      case 'lock:photos':
        await lockHousePhotos(tx, applicationId, this.clock.now(), actor);
        return;
    }
  }
}
