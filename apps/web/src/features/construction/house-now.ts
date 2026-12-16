import type { ProgressOutcome, StageStatus } from '@css/shared/construction';
import type { ConstructionSet } from '../../api/schemas/sync';
import type { QueuedUpdate } from '../../offline/construction-store';

export type HouseOfSet = ConstructionSet['houses'][number];

/** The update a house stands by, held by the phone, the server or both. */
export interface LastUpdate {
  clientUuid: string | null;
  serverId: string | null;
  stage: string;
  outcome: ProgressOutcome;
  on: string;
  own: boolean;
}

/** A house with what this phone wrote since the last pull counted in. */
export interface HouseNow extends HouseOfSet {
  last: LastUpdate | null;
  /** The refused updates, oldest first: they count for nothing. */
  refused: QueuedUpdate[];
  /** The phone's newest update that was not refused, whose way to the office the row shows. */
  sent: QueuedUpdate | null;
  /** The photos of the house still to go up, whichever update they belong to. */
  photosWaiting: number;
  /** Its photos the server refused. */
  photosRefused: QueuedUpdate['photosRefused'];
}

const STATUS_OF: Record<ProgressOutcome, StageStatus> = {
  in_progress: 'in_progress',
  stage_done: 'completed',
  blocked: 'blocked',
};

/**
 * Where a house stands on this phone: the server's word of the last pull, with the updates written
 * since laid over it, so a stage finished without network opens the next one at once.
 */
export function houseNow(house: HouseOfSet, queued: readonly QueuedUpdate[]): HouseNow {
  const own = queued.filter((u) => u.applicationId === house.applicationId);
  const counted = own.filter((u) => u.state !== 'failed');
  const ahead = counted.filter((u) => u.ahead);
  const status = new Map(house.stages.map((s) => [s.key, s.status]));
  for (const update of ahead) {
    status.set(update.stage, STATUS_OF[update.outcome]);
    if (update.outcome !== 'stage_done') continue;
    const next = house.stages.find((s) => status.get(s.key) !== 'completed');
    if (next && status.get(next.key) === 'pending') status.set(next.key, 'in_progress');
  }
  const stages = house.stages.map(({ key }) => ({ key, status: status.get(key)! }));
  const currentStage = stages.find((s) => s.status !== 'completed')?.key ?? null;
  const newest = ahead.at(-1);
  const held = house.lastUpdate;
  const heldRow = held ? counted.find((u) => u.serverId === held.id) : undefined;
  return {
    ...house,
    stages,
    currentStage,
    mayRecord: house.mayRecord && currentStage !== null,
    stuckIssueOpen: house.stuckIssueOpen || ahead.some((u) => u.outcome === 'blocked'),
    last: newest
      ? { ...newest, own: true }
      : held
        ? {
            clientUuid: heldRow?.clientUuid ?? null,
            serverId: held.id,
            stage: held.stage,
            outcome: held.outcome,
            on: held.on,
            own: held.own,
          }
        : null,
    refused: own.filter((u) => u.state === 'failed'),
    sent: newest ?? heldRow ?? null,
    photosWaiting: counted.reduce((sum, u) => sum + u.photosWaiting, 0),
    photosRefused: counted.flatMap((u) => u.photosRefused),
  };
}

/**
 * Whether the person may take the last update back: one the office has not got at any time, one it
 * holds only on its own day, and none while it is on its way.
 */
export function mayTakeBack(house: HouseNow, today: string): boolean {
  const { last, sent } = house;
  if (!last?.own || house.status !== 'implementation') return false;
  return last.serverId ? last.on === today : sent?.state === 'pending';
}
