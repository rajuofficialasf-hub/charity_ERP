import { houseProgress, type ProgressOutcome } from '@css/shared/construction';
import { STABLE_ID_TIME } from '../../../src/core/stable-id.js';
import { type SeedContext, seedId } from '../../context.js';

/**
 * The updates of the demo's work done stage by stage, a house's or a tube well's: their days, their
 * ids and the rows they make, written the way the API writes them, so where the work stands is read
 * from them as from any update.
 */
export interface DemoUpdate {
  stage: string;
  outcome: ProgressOutcome;
  /** Days after the seed's date. */
  day: number;
  comment?: string;
}

export const DONE = 'stage_done';

const DAY = 24 * 60 * 60 * 1000;
/** Noon in Dhaka on a day after the seed's date. */
export const noon = (day: number) => new Date(STABLE_ID_TIME + day * DAY + DAY / 4).toISOString();

/**
 * A stable id whose time part is the row's own: where the work stands is read from its updates in
 * the order of their ids, as the API writes them.
 */
export function timedId(key: string, at: string): string {
  const time = new Date(at).getTime().toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}${seedId(key).slice(13)}`;
}

/** The id of the update of person n on the session with this code. */
export const updateIdOf = (code: string, n: number, u: DemoUpdate) =>
  timedId(`activity:${code}:${n}:${u.stage}:${u.outcome}`, noon(u.day));

/** Where the work of person n stands after these updates. */
export const progressOf = (
  stageKeys: readonly string[],
  code: string,
  n: number,
  updates: readonly DemoUpdate[],
) =>
  houseProgress(
    [...stageKeys],
    updates.map((u) => ({ ...u, id: updateIdOf(code, n, u), at: new Date(noon(u.day)) })),
  );

/** Writes the updates of one application, by the person who did the work, and the stages they make. */
export async function writeStageUpdates(
  ctx: SeedContext,
  work: {
    code: string;
    n: number;
    projectId: string;
    applicationId: string;
    by: string;
    updates: readonly DemoUpdate[];
    progress: ReturnType<typeof progressOf>;
  },
): Promise<void> {
  const { code, n, projectId, applicationId, by, updates, progress } = work;
  for (const u of updates) {
    const id = updateIdOf(code, n, u);
    await ctx.upsert('activities', {
      id,
      project_id: projectId,
      application_id: applicationId,
      type: 'construction',
      stage: u.stage,
      outcome: u.outcome,
      done_by: by,
      done_at: noon(u.day),
      comment: u.comment ?? null,
      // a finished stage announced its photo, which the demo's phone never sent
      photos_expected: u.outcome === DONE ? 1 : 0,
      client_uuid: id,
      created_at: noon(u.day),
      created_by: by,
      updated_by: by,
    });
  }
  for (const s of progress.stages.filter((x) => progress.started && x.status !== 'pending'))
    await ctx.upsert('construction_stages', {
      id: seedId(`construction-stage:${code}:${n}:${s.key}`),
      application_id: applicationId,
      stage_key: s.key,
      status: s.status,
      started_at: s.startedAt?.toISOString() ?? null,
      completed_at: s.completedAt?.toISOString() ?? null,
      last_activity_id: s.lastUpdateId,
      created_by: by,
      updated_by: by,
    });
}
