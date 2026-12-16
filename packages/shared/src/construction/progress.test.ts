import { describe, expect, it } from 'vitest';
import {
  constructionUpdateSchema,
  houseProgress,
  type ProgressOutcome,
  type StandingUpdate,
  stepBackSchema,
} from './progress.js';

const STAGES = ['foundation', 'walls', 'roof'];
const updates = (...rows: [stage: string, outcome: ProgressOutcome][]): StandingUpdate[] =>
  rows.map(([stage, outcome], i) => ({
    id: `u${i + 1}`,
    stage,
    outcome,
    at: new Date(Date.UTC(2026, 11, i + 1)),
  }));
const states = (rows: StandingUpdate[]) => houseProgress(STAGES, rows).stages.map((s) => s.status);

describe('where a house stands', () => {
  it('waits at the first stage until something is written', () => {
    const p = houseProgress(STAGES, []);
    expect(p).toMatchObject({ current: 'foundation', started: false });
    expect(p.stages.map((s) => s.status)).toEqual(['pending', 'pending', 'pending']);
  });

  it('opens the next stage at once when one is done', () => {
    const p = houseProgress(
      STAGES,
      updates(['foundation', 'in_progress'], ['foundation', 'stage_done']),
    );
    expect(p.current).toBe('walls');
    expect(p.stages).toMatchObject([
      {
        status: 'completed',
        startedAt: new Date('2026-12-01'),
        completedAt: new Date('2026-12-02'),
      },
      { status: 'in_progress', startedAt: new Date('2026-12-02'), completedAt: null },
      { status: 'pending', startedAt: null },
    ]);
  });

  it('is stuck only while the latest update says so', () => {
    const stuck = updates(['foundation', 'stage_done'], ['walls', 'blocked']);
    expect(states(stuck)).toEqual(['completed', 'blocked', 'pending']);
    expect(
      states(updates(['foundation', 'stage_done'], ['walls', 'blocked'], ['walls', 'in_progress'])),
    ).toEqual(['completed', 'in_progress', 'pending']);
  });

  it('has no current stage once every stage is done', () => {
    const p = houseProgress(
      STAGES,
      updates(['foundation', 'stage_done'], ['walls', 'stage_done'], ['roof', 'stage_done']),
    );
    expect(p.current).toBeNull();
    expect(p.stages.every((s) => s.status === 'completed')).toBe(true);
  });

  it('stands at a reopened stage, and what was written of a later one waits', () => {
    // the done update of the first stage was taken back; a stuck one of the second still counts
    expect(states(updates(['walls', 'blocked']))).toEqual(['in_progress', 'pending', 'pending']);
    expect(houseProgress(STAGES, updates(['walls', 'blocked'])).current).toBe('foundation');
  });

  it('keeps the days in order when an update is written for an earlier one', () => {
    const on = (id: string, stage: string, outcome: ProgressOutcome, day: number) => ({
      id,
      stage,
      outcome,
      at: new Date(Date.UTC(2026, 11, day)),
    });
    const p = houseProgress(STAGES, [
      on('a', 'foundation', 'in_progress', 10),
      on('b', 'foundation', 'in_progress', 8),
      on('c', 'foundation', 'stage_done', 9),
      on('d', 'walls', 'stage_done', 2),
    ]);
    expect(p.stages).toMatchObject([
      { startedAt: new Date('2026-12-08'), completedAt: new Date('2026-12-09') },
      { startedAt: new Date('2026-12-09'), completedAt: new Date('2026-12-09') },
      { startedAt: new Date('2026-12-09'), completedAt: null },
    ]);
  });

  it('asks the work of a stage added after the finished ones', () => {
    const done = updates(
      ['foundation', 'stage_done'],
      ['walls', 'stage_done'],
      ['roof', 'stage_done'],
    );
    expect(houseProgress([...STAGES, 'final_photo'], done).current).toBe('final_photo');
  });
});

describe('an update of a house', () => {
  const body = {
    clientUuid: '019a2c3e-7b1d-7c2a-9b1e-2d3f4a5b6c7d',
    stage: 'foundation',
    outcome: 'in_progress',
    on: '2026-12-16',
    photoCount: 0,
  };
  const codes = (value: object) =>
    constructionUpdateSchema
      .safeParse({ ...body, ...value })
      .error?.issues.map((i) => `${i.path.join('.')}:${i.message}`) ?? [];

  it('asks a photo of a finished stage', () => {
    expect(codes({})).toEqual([]);
    expect(codes({ outcome: 'stage_done' })).toEqual(['photoCount:validation.stage_photo']);
    expect(codes({ outcome: 'stage_done', photoCount: 1 })).toEqual([]);
    expect(codes({ photoCount: 11 })).toHaveLength(1);
  });

  it('takes a problem only with a stuck stage', () => {
    const issue = { typeCode: 'material_shortage', description: 'রড আসেনি' };
    expect(codes({ outcome: 'blocked', issue })).toEqual([]);
    expect(codes({ issue })).toEqual(['issue:validation.unknown_parameter']);
    expect(codes({ outcome: 'blocked', issue: { ...issue, description: '  ' } })).toHaveLength(1);
  });

  it('steps back only with a reason', () => {
    expect(stepBackSchema.safeParse({ stage: 'walls', reason: ' ' }).success).toBe(false);
    expect(stepBackSchema.safeParse({ stage: 'walls', reason: 'ভুল ছিল' }).success).toBe(true);
  });
});
