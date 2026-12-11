import { describe, expect, it } from 'vitest';
import { approvalRoom, approvalRoomQuerySchema } from './approval-room.js';

// The room an approval has under the project's target and its allocated budget: a warning, never
// a refusal, and never a money figure.
const project = {
  target: 100,
  approved: 98,
  allocatedPaisa: 150_000_00n,
  approvedPaisa: 98n * 1_500_00n,
  costPaisa: 1_500_00n,
};

describe('the approval room', () => {
  it('has no room and no warning without a target or a cost', () => {
    expect(
      approvalRoom({ ...project, target: null, allocatedPaisa: 0n, costPaisa: null }, 5),
    ).toEqual({ target: null, approved: 98, targetRoom: null, warnings: [] });
  });

  it('warns past the target when no room is left', () => {
    const full = { ...project, approved: 100, approvedPaisa: 100n * 1_500_00n };
    expect(approvalRoom(full, 1)).toEqual({
      target: 100,
      approved: 100,
      targetRoom: 0,
      warnings: ['over_target', 'over_budget'],
    });
  });

  it('warns when the approvals asked are more than the room', () => {
    expect(approvalRoom(project, 2).warnings).toEqual([]);
    expect(approvalRoom(project, 3)).toMatchObject({
      targetRoom: 2,
      warnings: ['over_target', 'over_budget'],
    });
  });

  it('warns of the budget alone when the money runs out before the target', () => {
    const dearer = {
      ...project,
      approved: 90,
      approvedPaisa: 90n * 1_600_00n,
      costPaisa: 1_600_00n,
    };
    expect(approvalRoom(dearer, 5)).toEqual({
      target: 100,
      approved: 90,
      targetRoom: 10,
      warnings: ['over_budget'],
    });
  });

  it('never counts a negative room once the target is passed', () => {
    const past = { ...project, approved: 116, approvedPaisa: 116n * 1_500_00n };
    expect(approvalRoom(past, 1)).toMatchObject({
      targetRoom: 0,
      warnings: ['over_target', 'over_budget'],
    });
  });

  it('never warns of the budget without an allocation', () => {
    expect(approvalRoom({ ...project, allocatedPaisa: 0n }, 50).warnings).toEqual(['over_target']);
  });

  it('asks for 1 to 100000 approvals, 1 when none is said', () => {
    expect(approvalRoomQuerySchema.parse({})).toEqual({ count: 1 });
    expect(approvalRoomQuerySchema.parse({ count: '50' })).toEqual({ count: 50 });
    expect(approvalRoomQuerySchema.safeParse({ count: '0' }).success).toBe(false);
    expect(approvalRoomQuerySchema.safeParse({ count: '100001' }).success).toBe(false);
  });
});
