import { type StagedWork, stagedWork } from '@css/shared/construction';

/** The kind of stage by stage work, as the texts name it. */
export type WorkKind = 'house' | 'tube_well';

/** What the pages of stage by stage work read of a session's or an application's workflow. */
export interface WorkOf {
  kind: WorkKind;
  staged: StagedWork;
}

const HOUSE = stagedWork('construction')!;

/** The work of an application's record; null for an application without stage by stage work. */
export const workOfRecord = (a: { stagedWork?: string | null }): WorkOf | null =>
  a.stagedWork ? workOf(a.stagedWork) : null;

/** Whether a workflow builds houses stage by stage (its pages name the house and its people). */
export const buildsHouses = (workflowKey: string | null | undefined): boolean =>
  stagedWork(workflowKey) !== null && workOf(workflowKey).kind === 'house';

/** The work of a workflow: a tube well for safe water, a house otherwise. */
export function workOf(workflowKey: string | null | undefined): WorkOf {
  const staged = stagedWork(workflowKey);
  return staged && workflowKey === 'advance_voucher'
    ? { kind: 'tube_well', staged }
    : { kind: 'house', staged: HOUSE };
}
