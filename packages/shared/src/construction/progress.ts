import { z } from 'zod';
import { ISSUE_LIMITS } from '../issues/rules.js';

/** What a day's update says of the house's stage: going on, done or stuck. */
export const PROGRESS_OUTCOMES = ['in_progress', 'stage_done', 'blocked'] as const;
export type ProgressOutcome = (typeof PROGRESS_OUTCOMES)[number];

/** A stage waits, is being worked on, is stuck or is done. */
export const STAGE_STATUSES = ['pending', 'in_progress', 'blocked', 'completed'] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const PROGRESS_LIMITS = { comment: 1000, reason: 1000, photos: 10 } as const;

const stageKey = z.string().regex(/^[a-z0-9_]{1,64}$/);
const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * One update of a house (contract `ConstructionUpdate`). A finished stage announces at least one
 * photo, uploaded or still on the phone; the problem of a stuck one is told here, and the server
 * asks for it unless an earlier stuck update's problem is still open.
 */
export const constructionUpdateSchema = z
  .strictObject({
    /** The phone's id of the update, which the server accepts once. */
    clientUuid: z.uuid(),
    /** The stage the writer saw as the current one. */
    stage: stageKey,
    outcome: z.enum(PROGRESS_OUTCOMES),
    /** The day of the work. */
    on: z.iso.date(),
    comment: text(PROGRESS_LIMITS.comment).optional(),
    photoCount: z.int().min(0).max(PROGRESS_LIMITS.photos),
    issue: z
      .strictObject({
        typeCode: z.string().min(1).max(64),
        description: text(ISSUE_LIMITS.description),
      })
      .optional(),
  })
  .superRefine((update, ctx) => {
    if (update.outcome === 'stage_done' && update.photoCount < 1)
      ctx.addIssue({ code: 'custom', path: ['photoCount'], message: 'validation.stage_photo' });
    if (update.outcome !== 'blocked' && update.issue !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['issue'],
        message: 'validation.unknown_parameter',
      });
  });
export type ConstructionUpdateBody = z.infer<typeof constructionUpdateSchema>;

/** The office moving a house back to a finished stage, with the reason. */
export const stepBackSchema = z.strictObject({
  stage: stageKey,
  reason: text(PROGRESS_LIMITS.reason),
});
export type StepBackBody = z.infer<typeof stepBackSchema>;

/** An update that still counts: one nobody took back. */
export interface StandingUpdate {
  id: string;
  stage: string;
  outcome: ProgressOutcome;
  at: Date;
}

export interface StageProgress {
  key: string;
  status: StageStatus;
  startedAt: Date | null;
  completedAt: Date | null;
  /** The update the state comes from. */
  lastUpdateId: string | null;
}

export interface HouseProgress {
  stages: StageProgress[];
  /** The stage the house stands at: the first one not done; null once every stage is done. */
  current: string | null;
  /** Whether any update counts. */
  started: boolean;
}

/**
 * Where a house stands, read from its updates in the order the server took them: a stage is done
 * once an update says so and no earlier stage is open, the first stage not done is the current
 * one, and everything after it waits. A finished stage opens the next one at once. The current
 * stage is stuck when the latest update that counts says so of it. An update may be written for an
 * earlier day, so the days are read in order: no stage starts before the one before it ended, and
 * none ends before it started.
 */
export function houseProgress(
  stageKeys: readonly string[],
  updates: readonly StandingUpdate[],
): HouseProgress {
  const last = updates.at(-1);
  const stages: StageProgress[] = [];
  let current: string | null = null;
  let openedAt: Date | null = null;
  for (const key of stageKeys) {
    const own = updates.filter((u) => u.stage === key);
    if (current !== null) {
      stages.push({
        key,
        status: 'pending',
        startedAt: null,
        completedAt: null,
        lastUpdateId: null,
      });
      continue;
    }
    const done = own.filter((u) => u.outcome === 'stage_done').at(-1);
    const startedAt = own.length ? later(openedAt, earliest(own)) : openedAt;
    if (done) {
      const completedAt = later(startedAt, done.at);
      stages.push({ key, status: 'completed', startedAt, completedAt, lastUpdateId: done.id });
      openedAt = completedAt;
      continue;
    }
    current = key;
    const stuck = last?.stage === key && last.outcome === 'blocked';
    stages.push({
      key,
      // the first stage waits only until something of the house is written
      status: stuck ? 'blocked' : last ? 'in_progress' : 'pending',
      startedAt,
      completedAt: null,
      lastUpdateId: own.at(-1)?.id ?? null,
    });
  }
  return { stages, current, started: updates.length > 0 };
}

const later = (a: Date | null, b: Date): Date => (a && a > b ? a : b);
const earliest = (updates: readonly StandingUpdate[]): Date =>
  new Date(Math.min(...updates.map((u) => u.at.getTime())));
