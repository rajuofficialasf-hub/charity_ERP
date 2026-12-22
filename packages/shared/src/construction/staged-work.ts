import {
  FINAL_PHOTO_STAGE,
  FUND_SENT_STAGE,
  type LastStage,
  VERIFIED_STAGE,
  VOUCHER_SUBMITTED_STAGE,
  WORK_COMPLETED_STAGE,
  WORKERS_ASSIGNED_STAGE,
} from '../projects/stages.js';
import { HOUSE_WORKER_KINDS, type HouseWorkerKind } from './workers.js';

/** The workflows whose applications are worked stage by stage: a house, a tube well. */
export const STAGED_WORKFLOWS = ['construction', 'advance_voucher'] as const;
export type StagedWorkflow = (typeof STAGED_WORKFLOWS)[number];

/** What the stage by stage work of a workflow looks like. */
export interface StagedWork {
  /** The step that opens the work, before the first stage the PM wrote. */
  entryStage: string;
  /** The stage that keeps the last place of the PM's list. */
  lastStage: LastStage;
  /** The workflow's own steps around the PM's stages; none of them is a stage of that list. */
  ownSteps: readonly string[];
  /** The people an application needs before its work starts. */
  needs: readonly HouseWorkerKind[];
  /** The people the office may give an application. */
  gives: readonly HouseWorkerKind[];
  /** Whether the volunteer who brought the application writes its progress. */
  ownerWrites: boolean;
  /**
   * Whether the office completes the finished work itself, at a fixed cost, with its own vouchers
   * and a receiver decided when the owner cannot take it; other work is settled by its vouchers.
   */
  completedByOffice: boolean;
  /** The outcome the workflow gives work that was finished. */
  doneOutcome: string;
}

const STAGED_WORK: Record<StagedWorkflow, StagedWork> = {
  // a house waits for its paid volunteer and its Local daee, and the paid volunteer writes
  construction: {
    entryStage: WORKERS_ASSIGNED_STAGE,
    lastStage: FINAL_PHOTO_STAGE,
    ownSteps: [WORKERS_ASSIGNED_STAGE],
    needs: HOUSE_WORKER_KINDS,
    gives: HOUSE_WORKER_KINDS,
    ownerWrites: false,
    completedByOffice: true,
    doneOutcome: 'built',
  },
  // a tube well waits for its first advance; its own volunteer writes, a paid volunteer may too
  advance_voucher: {
    entryStage: FUND_SENT_STAGE,
    lastStage: WORK_COMPLETED_STAGE,
    ownSteps: [FUND_SENT_STAGE, VOUCHER_SUBMITTED_STAGE, VERIFIED_STAGE],
    needs: [],
    gives: ['paid_volunteer'],
    ownerWrites: true,
    completedByOffice: false,
    doneOutcome: 'installed',
  },
};

export const isStagedWorkflow = (key: string | null | undefined): key is StagedWorkflow =>
  STAGED_WORKFLOWS.includes(key as StagedWorkflow);

/** The workflows whose applications their own volunteer works on. */
export const OWNER_WORKFLOWS: readonly string[] = STAGED_WORKFLOWS.filter(
  // eslint-disable-next-line security/detect-object-injection -- a key of STAGED_WORKFLOWS
  (key) => STAGED_WORK[key].ownerWrites,
);

/**
 * The stages a count or a filter of this stage covers: the last stage of the list also holds the
 * work that went on to the workflow's own steps after it, finished and waiting to be settled.
 */
export const stagesHeldAt = (work: StagedWork, stage: string): string[] =>
  stage === work.lastStage
    ? [stage, ...work.ownSteps.filter((step) => step !== work.entryStage)]
    : [stage];

/**
 * Whether the work ended without being done: closed, with any outcome but the one its workflow
 * gives finished work (work finished before its project closed keeps that outcome).
 */
export const endedUndone = (
  work: StagedWork,
  application: { status: string; outcome: string | null },
): boolean => application.status === 'closed' && application.outcome !== work.doneOutcome;

/** The stage by stage work of a workflow; null for a workflow that has none. */
export function stagedWork(workflowKey: string | null | undefined): StagedWork | null {
  // eslint-disable-next-line security/detect-object-injection -- the key is one of STAGED_WORKFLOWS
  return isStagedWorkflow(workflowKey) ? STAGED_WORK[workflowKey] : null;
}
