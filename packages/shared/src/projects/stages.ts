import { z } from 'zod';
import { boundedLabel } from '../jsonb/common.js';

/** The last stage of a house: the beneficiary photographed with it. It is renamed, never moved. */
export const FINAL_PHOTO_STAGE = 'final_photo';

/** The step that starts the work once its people are named; no stage the PM writes. */
export const WORKERS_ASSIGNED_STAGE = 'worker_assigned';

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

export type StagesRefusal = 'repeated' | 'final_photo_last' | 'stage_reached';

/**
 * Why a change of a project's stages is refused, or null. The final photo stays the last one. A
 * stage with progress is renamed, never dropped or moved, so no history loses its stage; and a
 * new stage comes after everything an application in work has reached, so none is sent back.
 */
export function stagesRefusal(
  next: readonly Pick<ProjectStage, 'key'>[],
  before: readonly Pick<ProjectStage, 'key'>[],
  reached: ReachedStages,
): StagesRefusal | null {
  const keys = next.map((s) => s.key);
  if (new Set(keys).size !== keys.length) return 'repeated';
  const hadFinalPhoto = before.some((s) => s.key === FINAL_PHOTO_STAGE);
  if (
    (hadFinalPhoto || keys.includes(FINAL_PHOTO_STAGE)) &&
    keys.lastIndexOf(FINAL_PHOTO_STAGE) !== keys.length - 1
  )
    return 'final_photo_last';
  const order = before.map((s) => s.key);
  const used = order.filter((key) => reached.used.includes(key));
  if (keys.filter((key) => used.includes(key)).join() !== used.join()) return 'stage_reached';
  const open = order.filter((key) => reached.open.includes(key));
  if (keys.slice(0, open.length).join() !== open.join()) return 'stage_reached';
  return null;
}
