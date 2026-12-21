import { describe, expect, it } from 'vitest';
import { projectStages, stagesRefusal } from '../src/projects/stages.js';

const stage = (key: string, bn = key) => ({ key, label: { bn, en: key } });
const keys = (...list: string[]) => list.map((key) => stage(key));
const STARTING = keys('materials', 'foundation', 'roof', 'final_photo');

describe('the stages of a project', () => {
  it('are the list of its stages component, in its order', () => {
    expect(projectStages({ list: STARTING }).map((s) => s.key)).toEqual([
      'materials',
      'foundation',
      'roof',
      'final_photo',
    ]);
  });

  it('are none where the project holds no valid list', () => {
    expect(projectStages(undefined)).toEqual([]);
    expect(projectStages({})).toEqual([]);
    expect(projectStages({ list: 'broken' })).toEqual([]);
  });

  it('leave out the entry step an older template counted among them', () => {
    expect(projectStages({ list: [stage('worker_assigned'), ...STARTING] })).toHaveLength(4);
  });
});

describe('a change of the stages', () => {
  const none = { used: [], open: [] };

  it('is free while no house has reached one, as long as the final photo stays last', () => {
    expect(stagesRefusal(keys('wall', 'final_photo'), STARTING, none)).toBeNull();
    expect(stagesRefusal(keys('final_photo', 'wall'), STARTING, none)).toBe('final_photo_last');
    expect(stagesRefusal(keys('materials', 'roof'), STARTING, none)).toBe('final_photo_last');
  });

  it('asks no final photo of a project whose stages have none', () => {
    expect(stagesRefusal(keys('work_completed'), keys('work_started'), none)).toBeNull();
  });

  it('keeps the finished work of a tube well last, as the final photo of a house', () => {
    const tubeWell = keys('work_started', 'work_completed');
    const check = (next: ReturnType<typeof keys>) =>
      stagesRefusal(next, tubeWell, none, 'work_completed');
    expect(check(keys('work_started', 'pipe_sunk', 'work_completed'))).toBeNull();
    expect(check(keys('pipe_sunk', 'work_completed'))).toBeNull();
    expect(check(keys('work_completed', 'work_started'))).toBe('work_completed_last');
    expect(check(keys('work_started', 'pipe_sunk'))).toBe('work_completed_last');
    // a house's rule asks nothing of a tube well's list, and the other way round
    expect(check(keys('final_photo', 'work_completed'))).toBeNull();
  });

  it('refuses the same key twice', () => {
    expect(stagesRefusal(keys('wall', 'wall', 'final_photo'), STARTING, none)).toBe('repeated');
  });

  it('renames a reached stage, and neither drops nor moves it', () => {
    const reached = { used: ['materials', 'foundation'], open: ['materials', 'foundation'] };
    const renamed = STARTING.map((s) => (s.key === 'materials' ? stage('materials', 'ইট') : s));
    expect(stagesRefusal(renamed, STARTING, reached)).toBeNull();
    expect(stagesRefusal(keys('materials', 'roof', 'final_photo'), STARTING, reached)).toBe(
      'stage_reached',
    );
    expect(
      stagesRefusal(keys('foundation', 'materials', 'roof', 'final_photo'), STARTING, reached),
    ).toBe('stage_reached');
  });

  it('adds a new stage after the ones a house in work has reached, not among them', () => {
    const reached = { used: ['materials', 'foundation'], open: ['materials', 'foundation'] };
    expect(
      stagesRefusal(
        keys('materials', 'foundation', 'wall', 'roof', 'final_photo'),
        STARTING,
        reached,
      ),
    ).toBeNull();
    expect(
      stagesRefusal(
        keys('materials', 'earth', 'foundation', 'roof', 'final_photo'),
        STARTING,
        reached,
      ),
    ).toBe('stage_reached');
  });

  it('still adds a stage for the houses in work once another house is finished', () => {
    const reached = { used: STARTING.map((s) => s.key), open: ['materials'] };
    expect(
      stagesRefusal(
        keys('materials', 'foundation', 'wall', 'roof', 'final_photo'),
        STARTING,
        reached,
      ),
    ).toBeNull();
    expect(stagesRefusal(keys('materials', 'foundation', 'final_photo'), STARTING, reached)).toBe(
      'stage_reached',
    );
  });
});
