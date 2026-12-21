import { describe, expect, it } from 'vitest';
import { isStagedWorkflow, STAGED_WORKFLOWS, stagedWork } from '../src/construction/index.js';
import { WORKFLOW_COMPONENTS, WORKFLOW_KEYS } from '../src/projects/index.js';

describe('the stage by stage work of a workflow', () => {
  it('is known for a house and a tube well, and for no other workflow', () => {
    expect(WORKFLOW_KEYS.filter(isStagedWorkflow)).toEqual([...STAGED_WORKFLOWS]);
    expect(stagedWork('distribution')).toBeNull();
    expect(stagedWork(null)).toBeNull();
    expect(stagedWork(undefined)).toBeNull();
  });

  it('of a house starts with its two people and ends with the final photo', () => {
    expect(stagedWork('construction')).toEqual({
      entryStage: 'worker_assigned',
      lastStage: 'final_photo',
      ownSteps: ['worker_assigned'],
      needs: ['paid_volunteer', 'local_daee'],
      gives: ['paid_volunteer', 'local_daee'],
      ownerWrites: false,
    });
  });

  it('of a tube well starts with the advance, needs nobody and is written by its own volunteer', () => {
    expect(stagedWork('advance_voucher')).toEqual({
      entryStage: 'fund_sent',
      lastStage: 'work_completed',
      ownSteps: ['fund_sent', 'voucher_submitted', 'verified'],
      needs: [],
      gives: ['paid_volunteer'],
      ownerWrites: true,
    });
  });

  it('keeps the stages and the issue log on from the start, where a stuck stage tells its problem', () => {
    for (const key of STAGED_WORKFLOWS) {
      expect(WORKFLOW_COMPONENTS[key]).toEqual(expect.arrayContaining(['stages', 'issue_log']));
    }
  });
});
