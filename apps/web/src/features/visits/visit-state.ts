import type { ColorTone } from '@/ui';
import type { VisitSet } from '../../api/schemas/sync';
import type { QueuedVisit } from '../../offline/visits-store';

/** An application waiting for its visit, as the phone's data set gives it. */
export type VisitApplication = VisitSet['applications'][number];

/** Where the visit of an application stands, as this phone sees it. */
export type VisitState = 'waiting' | 'revisit' | 'on_phone' | 'visited';

export const VISIT_TONE: Record<VisitState, ColorTone> = {
  waiting: 'info',
  revisit: 'warning',
  on_phone: 'info',
  visited: 'success',
};

/**
 * A visit kept on the phone and not refused stands for the visit until the next pull names it; the
 * server's word comes next, and an open request for another visit before a plain wait.
 */
export function visitState(application: VisitApplication, queued: readonly QueuedVisit[]) {
  if (queued.some((q) => q.applicationId === application.applicationId && q.state !== 'failed'))
    return 'on_phone';
  if (application.visited) return 'visited';
  return application.revisitComment ? 'revisit' : 'waiting';
}

/** Whether the visit is still to be made from this phone. */
export const visitDue = (state: VisitState) => state === 'waiting' || state === 'revisit';
