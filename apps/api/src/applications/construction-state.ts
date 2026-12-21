import {
  houseProgress,
  type HouseProgress,
  PROGRESS_OUTCOMES,
  type ProgressOutcome,
  type StandingUpdate,
} from '@css/shared/construction';
import { projectStages, STAGES_COMPONENT } from '@css/shared/projects';
import { z } from 'zod';
import type { Tx } from '../core/prisma.service.js';
import { lockFilesOf } from '../files/locks.js';

/** The permission that writes the progress of a house or a tube well. */
export const PROGRESS_PERMISSION = 'progress.update';
/** The type of the activities that carry a house's updates. */
export const CONSTRUCTION_ACTIVITY = 'construction';
/** The kind of an update's photos, which is their slot too. */
export const CONSTRUCTION_PHOTO = 'construction_proof';

export const progressOutcome = (value: string | null): ProgressOutcome =>
  z.enum(PROGRESS_OUTCOMES).parse(value);

/** The stages of a construction project, in its own order. */
export async function stagesOf(db: Tx, projectId: string) {
  const component = await db.projectComponent.findUnique({
    where: { projectId_componentKey: { projectId, componentKey: STAGES_COMPONENT } },
    select: { settings: true },
  });
  return projectStages(component?.settings);
}

/**
 * The stage the application carries: where the work stands, its last one once all are done, and
 * the step that opened the work while no update counts.
 */
export function standsAt(progress: HouseProgress, entryStage: string): string {
  if (!progress.started) return entryStage;
  return progress.current ?? progress.stages.at(-1)?.key ?? entryStage;
}

/** An update that counts, with the photos its writer announced. */
export interface HouseUpdate extends StandingUpdate {
  photosExpected: number;
}

/** The updates of a house that count, in the order the server took them. */
export async function standingUpdates(db: Tx, applicationId: string): Promise<HouseUpdate[]> {
  const rows = await db.activity.findMany({
    where: {
      applicationId,
      type: CONSTRUCTION_ACTIVITY,
      withdrawnAt: null,
      stage: { not: null },
    },
    orderBy: { id: 'asc' },
    select: { id: true, stage: true, outcome: true, doneAt: true, photosExpected: true },
  });
  return rows.map((r) => ({
    id: r.id,
    stage: r.stage!,
    outcome: progressOutcome(r.outcome),
    at: r.doneAt,
    photosExpected: r.photosExpected ?? 0,
  }));
}

/**
 * The last word on each of these houses: its latest update that counts with its stage, and the
 * latest day any of them was written for.
 */
export async function latestUpdates(db: Tx, applicationIds: readonly string[]) {
  if (!applicationIds.length) return new Map<string, { blockedAt: string | null; on: string }>();
  const rows = await db.$queryRaw<
    { application_id: string; stage: string; outcome: string; on: string }[]
  >`
    SELECT DISTINCT ON (application_id) application_id, stage, outcome,
           to_char(max(done_on) OVER (PARTITION BY application_id), 'YYYY-MM-DD') AS on
      FROM activities
     WHERE application_id = ANY(${applicationIds}::uuid[]) AND type = ${CONSTRUCTION_ACTIVITY}
       AND withdrawn_at IS NULL AND stage IS NOT NULL
     ORDER BY application_id, id DESC`;
  return new Map(
    rows.map((r) => [
      r.application_id,
      { blockedAt: r.outcome === 'blocked' ? r.stage : null, on: r.on },
    ]),
  );
}

/** The photos of a house's updates on the server, not removed and not found infected. */
async function photosOn(db: Tx, updateIds: readonly string[]): Promise<Map<string, number>> {
  if (!updateIds.length) return new Map();
  const rows = await db.$queryRaw<{ entity_id: string; n: number }[]>`
    SELECT l.entity_id, count(DISTINCT f.id)::int AS n
      FROM file_links l JOIN files f ON f.id = l.file_id
     WHERE l.entity_id = ANY(${updateIds}::uuid[]) AND l.entity_type = 'activity'
       AND f.kind = ${CONSTRUCTION_PHOTO} AND f.deleted_at IS NULL AND f.virus_scan <> 'infected'
     GROUP BY l.entity_id`;
  return new Map(rows.map((r) => [r.entity_id, r.n]));
}

/** What the completion of a house asks of its stages and their photos. */
export interface HouseState {
  /** The project's stages, in their order. */
  stages: Awaited<ReturnType<typeof stagesOf>>;
  /** The updates that count, in their order. */
  updates: HouseUpdate[];
  progress: HouseProgress;
  /** The finished stages that have no photo on the server, in their order. */
  withoutPhoto: string[];
  /** Photos the updates announced that are not on the server yet. */
  waiting: number;
}

/** Where a house stands with its photos; an update taken back, and its photos, never count. */
export async function houseState(
  db: Tx,
  house: { id: string; projectId: string },
): Promise<HouseState> {
  const stages = await stagesOf(db, house.projectId);
  const updates = await standingUpdates(db, house.id);
  const progress = houseProgress(
    stages.map((s) => s.key),
    updates,
  );
  const photos = await photosOn(
    db,
    updates.map((u) => u.id),
  );
  const on = (id: string) => photos.get(id) ?? 0;
  // a stage's photo may come with any of its updates, the last one or an earlier day's
  const pictured = new Set(updates.filter((u) => on(u.id) > 0).map((u) => u.stage));
  return {
    stages,
    updates,
    progress,
    withoutPhoto: progress.stages
      .filter((s) => s.status === 'completed' && !pictured.has(s.key))
      .map((s) => s.key),
    waiting: updates.reduce((sum, u) => sum + Math.max(0, u.photosExpected - on(u.id)), 0),
  };
}

/** How many issues of the house wait for their solution. */
export const openIssuesOf = (db: Tx, applicationId: string): Promise<number> =>
  db.issue.count({ where: { applicationId, status: { not: 'resolved' } } });

/** Makes the photos of a completed house read-only, those of the updates taken back with them. */
export async function lockHousePhotos(
  tx: Tx,
  applicationId: string,
  now: Date,
  actor: string,
): Promise<void> {
  const updates = await tx.activity.findMany({
    where: { applicationId, type: CONSTRUCTION_ACTIVITY },
    select: { id: true },
  });
  await lockFilesOf(
    tx,
    ['activity'],
    updates.map((u) => u.id),
    now,
    actor,
  );
}
