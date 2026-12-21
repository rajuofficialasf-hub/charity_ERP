import { z } from 'zod';
import { boundedLabel } from '../jsonb/common.js';

/** The last stage of a house: the beneficiary photographed with it. It is renamed, never moved. */
export const FINAL_PHOTO_STAGE = 'final_photo';

/** The step that starts the work once its people are named; no stage the PM writes. */
export const WORKERS_ASSIGNED_STAGE = 'worker_assigned';

/** The last stage of a tube well: the work finished, with the tube well's photo. Renamed, never moved. */
export const WORK_COMPLETED_STAGE = 'work_completed';

/** The step that opens the work of a tube well: its first advance sent. No stage the PM writes. */
export const FUND_SENT_STAGE = 'fund_sent';

/** The two steps after a tube well's work: its statement sent, and verified. */
export const VOUCHER_SUBMITTED_STAGE = 'voucher_submitted';
export const VERIFIED_STAGE = 'verified';

/** The stage that keeps the last place of a project's list, by the kind of work. */
export type LastStage = typeof FINAL_PHOTO_STAGE | typeof WORK_COMPLETED_STAGE;

/** The component that holds the stages the PM writes for the project. */
export const STAGES_COMPONENT = 'stages';

const projectStageSchema = z.object({ key: z.string(), label: boundedLabel });
export type ProjectStage = z.infer<typeof projectStageSchema>;

/**
 * The stages of a project in their order, read from the stored settings of its stages component;
 * none where the project holds no valid list. The API, the screens and the phone read the stages
 * through this function.
 */
export function projectStages(settings: unknown): ProjectStage[] {
  const parsed = z.object({ list: z.array(projectStageSchema) }).safeParse(settings);
  return parsed.success ? parsed.data.list.filter((s) => s.key !== WORKERS_ASSIGNED_STAGE) : [];
}

/** The stages the project's work has reached, by key. */
export interface ReachedStages {
  /** Every stage any application of the project holds progress on. */
  used: readonly string[];
  /** Those of the applications still in work. */
  open: readonly string[];
}

export type StagesRefusal = 'repeated' | `${LastStage}_last` | 'stage_reached';

/**
 * Why a change of a project's stages is refused, or null. The last stage of the work (the final
 * photo of a house, the finished work of a tube well) stays the last one. A stage with progress is
 * renamed, never dropped or moved, so no history loses its stage; and a new stage comes after
 * everything an application in work has reached, so none is sent back.
 */
export function stagesRefusal(
  next: readonly Pick<ProjectStage, 'key'>[],
  before: readonly Pick<ProjectStage, 'key'>[],
  reached: ReachedStages,
  lastStage: LastStage = FINAL_PHOTO_STAGE,
): StagesRefusal | null {
  const keys = next.map((s) => s.key);
  if (new Set(keys).size !== keys.length) return 'repeated';
  const hadLast = before.some((s) => s.key === lastStage);
  if ((hadLast || keys.includes(lastStage)) && keys.lastIndexOf(lastStage) !== keys.length - 1)
    return `${lastStage}_last`;
  const order = before.map((s) => s.key);
  const used = order.filter((key) => reached.used.includes(key));
  if (keys.filter((key) => used.includes(key)).join() !== used.join()) return 'stage_reached';
  const open = order.filter((key) => reached.open.includes(key));
  if (keys.slice(0, open.length).join() !== open.join()) return 'stage_reached';
  return null;
}
