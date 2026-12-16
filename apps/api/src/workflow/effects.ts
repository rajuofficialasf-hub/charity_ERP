import type { Tx } from '../core/prisma.service.js';
import type { ApplicationEvents } from '../notifications/application-events.js';
import { effectKey, BUILT_EFFECTS } from './registry.js';

/** What a transition's effects write into its audit entry and queue for after the commit. */
export interface EffectOutcome {
  /** The audit action the template names; the engine's default when none does. */
  auditAction: string | null;
  /** The notification keys to publish once the state is written. */
  notify: string[];
  /** The answers are locked from here on (the approved state keeps them read-only). */
  locked: boolean;
  /** Effects the template names whose module is not built yet; the audit entry lists them. */
  pending: string[];
  /** The outcome the move writes on the application, when the template sets one. */
  outcome: string | null;
  /** Effects that write inside the move's transaction, in the template's order. */
  run: SideEffect[];
}

/** The effects that write rows of their own when they run; an alert names its kind. */
export type SideEffect =
  | 'score.compute'
  | 'score.snapshot'
  | 'waitlist.enqueue'
  | 'waitlist.dequeue'
  | 'ledger.post:spent'
  | 'lock:photos'
  | `alert.raise:${string}`;

/** The writers of the side effects, given to the engine by the container. */
export interface SideEffectRunner {
  run(tx: Tx, effect: SideEffect, applicationId: string, actor: string): Promise<void>;
}

/**
 * The built effects of the catalogue (docs/architecture/WORKFLOW_ENGINE.md, "Effect catalogue"),
 * read from a transition's list into one outcome the engine applies: the audit entry, the
 * notifications, the lock, and the side effects that write their own rows (the score, the
 * fixed cost in the budget, the lock of a house's photos). The approval's ledger row is written by the engine's
 * reconciliation of Approved after the move. The quota effect records nothing until its module
 * exists, and says so in the audit entry rather than passing silently.
 */
export function readEffects(effects: readonly string[], events: ApplicationEvents): EffectOutcome {
  const out: EffectOutcome = {
    auditAction: null,
    notify: [],
    locked: false,
    pending: [],
    run: [],
    outcome: null,
  };
  for (const name of effects) {
    const key = effectKey(name, BUILT_EFFECTS);
    const parameter = name.includes(':') ? name.slice(name.indexOf(':') + 1) : null;
    switch (key) {
      case 'audit':
        out.auditAction = parameter;
        break;
      case 'notify':
        if (parameter && events.knows(parameter)) out.notify.push(parameter);
        else out.pending.push(name);
        break;
      case 'lock:fields':
        out.locked = true;
        break;
      case 'score.compute':
      case 'score.snapshot':
      case 'waitlist.enqueue':
      case 'waitlist.dequeue':
        out.run.push(key);
        break;
      case 'needs_verification.link':
        // the person is bound or created by the application service's hook on the same move
        break;
      case 'outcome.set':
        out.outcome = parameter;
        break;
      case 'alert.raise':
        if (parameter) out.run.push(`alert.raise:${parameter}`);
        else out.pending.push(name);
        break;
      case 'activity.create':
      case 'stock.recompute':
      case 'profile.status':
        // the distribution service writes the activity, its stock movement and the profile's
        // status with the row or the decision the move belongs to; the stock account is a view
        // over the movements, so nothing is left to recompute
        break;
      case 'ledger.post:spent':
      case 'lock:photos':
        out.run.push(key);
        break;
      case 'ledger.post:approved':
        // the engine reconciles Approved after every move, so an approval needs nothing more here
        break;
      case 'quota.increment':
        out.pending.push(name);
        break;
      default:
        // a declared effect of a later module: the engine refuses the transition before this
        out.pending.push(name);
    }
  }
  return out;
}
