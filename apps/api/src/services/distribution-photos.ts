import { componentSettingsSchemas, uuidv7 } from '@css/shared';
import {
  HANDOVER_OUTCOMES,
  type PhotoNeeds,
  type PhotoRule,
  photosComplete,
  photosNeeded,
} from '@css/shared/distribution';
import type { Principal } from '../auth/principal.js';
import type { Tx } from '../core/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { WorkflowEngine } from '../workflow/engine.js';
import { lockApplications } from './help-history.js';

/** The file kind a distribution row's photos and the day's group photo are uploaded as. */
export const DISTRIBUTION_PHOTO = 'distribution_proof';
/** The trigger of the move that completes a distributed application. */
const PHOTOS_SYNCED = 'photos.synced';
/** The component whose settings hold the project's photo rule. */
const PHOTO_RULE_COMPONENT = 'distribution';
/** A project without a stored rule asks each beneficiary's own photo, the stricter reading. */
const DEFAULT_RULE: PhotoRule = 'individual';

/** The photo rule a distribution component's settings hold. */
function ruleOf(settings: unknown): PhotoRule {
  const parsed = componentSettingsSchemas.photo_rule.safeParse(settings);
  return parsed.success ? parsed.data.rule : DEFAULT_RULE;
}

/** The project's photo rule, from the settings of its distribution component. */
export async function projectPhotoRule(db: Tx, projectId: string): Promise<PhotoRule> {
  const row = await db.projectComponent.findUnique({
    where: { projectId_componentKey: { projectId, componentKey: PHOTO_RULE_COMPONENT } },
    select: { settings: true },
  });
  return ruleOf(row?.settings);
}

/**
 * The distribution photos on the server among the files `f` linked by `l`: of the right kind,
 * not removed and not found infected.
 */
const PROOF_ON_SERVER = Prisma.sql`l.entity_type = 'activity' AND f.kind = ${DISTRIBUTION_PHOTO}
  AND f.deleted_at IS NULL AND f.virus_scan <> 'infected'`;

/** Distribution photos on the server linked to these activities, counted per activity. */
async function photosOn(db: Tx, activityIds: readonly string[]): Promise<Map<string, number>> {
  if (!activityIds.length) return new Map();
  const rows = await db.$queryRaw<{ entity_id: string; n: number }[]>`
    SELECT l.entity_id, count(DISTINCT f.id)::int AS n
      FROM file_links l
      JOIN files f ON f.id = l.file_id
     WHERE l.entity_id = ANY(${activityIds}::uuid[]) AND ${PROOF_ON_SERVER}
     GROUP BY l.entity_id`;
  return new Map(rows.map((r) => [r.entity_id, r.n]));
}

/** A volunteer's handed-over applications on a session that lack a photo their rule asks. */
export interface PhotosOwed {
  projectId: string;
  volunteerId: string;
  count: number;
}

/**
 * The handed-over applications whose photos do not cover what their session's rule asks, counted
 * per session and volunteer: what `photoStateOf` reads of one application, read of every
 * application of the sessions in these states whose last handover row was marked before the
 * given time (the photos travel after the text, so a row is owed its photo only after a while).
 */
export async function photosOwed(
  db: Tx,
  projectStatuses: readonly string[],
  markedBefore: Date,
): Promise<PhotosOwed[]> {
  const groups = await db.$queryRaw<
    { project_id: string; volunteer_id: string; own: number; group: boolean; n: number }[]
  >`
    WITH handed AS (
      SELECT t.project_id, x.owner_volunteer_id AS volunteer_id, array_agg(t.id) AS row_ids,
             array_remove(array_agg(d.group_activity_id), NULL) AS group_ids
        FROM activities t
        JOIN distributions d ON d.activity_id = t.id
        JOIN applications x ON x.id = t.application_id
        JOIN projects p ON p.id = t.project_id
       WHERE p.status = ANY(${[...projectStatuses]}::text[])
         AND t.type = 'distribution' AND t.outcome = ANY(${[...HANDOVER_OUTCOMES]}::text[])
         AND x.owner_volunteer_id IS NOT NULL AND x.deleted_at IS NULL
       GROUP BY t.project_id, t.application_id, x.owner_volunteer_id
      HAVING max(t.done_at) < ${markedBefore}
    ), seen AS (
      SELECT h.project_id, h.volunteer_id,
             (SELECT count(DISTINCT f.id)::int FROM file_links l JOIN files f ON f.id = l.file_id
               WHERE l.entity_id = ANY(h.row_ids) AND ${PROOF_ON_SERVER}) AS own,
             EXISTS (SELECT 1 FROM file_links l JOIN files f ON f.id = l.file_id
                      WHERE l.entity_id = ANY(h.group_ids) AND ${PROOF_ON_SERVER}) AS "group"
        FROM handed h
    )
    SELECT project_id, volunteer_id, own, "group", count(*)::int AS n
      FROM seen GROUP BY project_id, volunteer_id, own, "group"`;
  if (!groups.length) return [];
  const components = await db.projectComponent.findMany({
    where: {
      projectId: { in: [...new Set(groups.map((g) => g.project_id))] },
      componentKey: PHOTO_RULE_COMPONENT,
    },
    select: { projectId: true, settings: true },
  });
  const rules = new Map(components.map((c) => [c.projectId, ruleOf(c.settings)]));
  const owed = new Map<string, PhotosOwed>();
  for (const g of groups) {
    const needs = photosNeeded(rules.get(g.project_id) ?? DEFAULT_RULE, 'distributed');
    if (photosComplete(needs, { own: g.own, group: g.group })) continue;
    const key = `${g.project_id}:${g.volunteer_id}`;
    const entry = owed.get(key) ?? {
      projectId: g.project_id,
      volunteerId: g.volunteer_id,
      count: 0,
    };
    entry.count += g.n;
    owed.set(key, entry);
  }
  return [...owed.values()];
}

/** Where an application's photos stand against what its handover rows need. */
export interface PhotoState {
  needs: PhotoNeeds;
  have: PhotoNeeds;
  /** Photos a row said its phone would send that are not on the server yet. */
  waiting: number;
}

/**
 * The photos of an application's handover rows: the own photos on any of its rows and the group
 * photo of any of their days, against what the project's rule asks of a handed-over package; and
 * how many photos the rows announced that have not arrived. Null without a handover row.
 */
export async function photoStateOf(db: Tx, applicationId: string): Promise<PhotoState | null> {
  const rows = await db.distribution.findMany({
    where: { activity: { applicationId, outcome: { in: [...HANDOVER_OUTCOMES] } } },
    select: {
      activityId: true,
      groupActivityId: true,
      photoCount: true,
      activity: { select: { projectId: true } },
    },
  });
  if (!rows.length) return null;
  const rule = await projectPhotoRule(db, rows[0]!.activity.projectId);
  const own = await photosOn(
    db,
    rows.map((r) => r.activityId),
  );
  const groups = rows.flatMap((r) => (r.groupActivityId ? [r.groupActivityId] : []));
  const group = await photosOn(db, groups);
  const ownCount = rows.reduce((sum, r) => sum + (own.get(r.activityId) ?? 0), 0);
  const waiting = rows.reduce(
    (sum, r) => sum + Math.max(0, r.photoCount - (own.get(r.activityId) ?? 0)),
    0,
  );
  return {
    needs: photosNeeded(rule, 'distributed'),
    have: { own: ownCount, group: groups.some((id) => (group.get(id) ?? 0) > 0) },
    waiting,
  };
}

/** Whether the application's photos cover what its rule asks. */
export async function photosRequiredPresent(db: Tx, applicationId: string): Promise<boolean> {
  const state = await photoStateOf(db, applicationId);
  return state !== null && photosComplete(state.needs, state.have);
}

/** Whether no photo a row announced still waits on the phone. */
export async function noPhotoWaiting(db: Tx, applicationId: string): Promise<boolean> {
  const state = await photoStateOf(db, applicationId);
  return state !== null && state.waiting === 0;
}

/**
 * The activity that carries a volunteer's group photos of one day on the project, made with the
 * day's first row that needs it. A row written by an official for the volunteer joins the
 * volunteer's own day.
 */
export async function groupActivityFor(
  tx: Tx,
  input: { projectId: string; volunteerUserId: string; on: string; actor: string },
): Promise<string> {
  const id = uuidv7();
  const doneAt = new Date(`${input.on}T12:00:00+06:00`);
  await tx.$executeRaw`
    INSERT INTO activities (id, project_id, application_id, type, done_by, done_at, created_by, updated_by)
    VALUES (${id}::uuid, ${input.projectId}::uuid, NULL, 'distribution',
            ${input.volunteerUserId}::uuid, ${doneAt}, ${input.actor}::uuid, ${input.actor}::uuid)
    ON CONFLICT (project_id, done_by, done_on)
      WHERE type = 'distribution' AND application_id IS NULL DO NOTHING`;
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM activities
     WHERE project_id = ${input.projectId}::uuid AND done_by = ${input.volunteerUserId}::uuid
       AND done_on = ${input.on}::date AND type = 'distribution' AND application_id IS NULL`;
  return row!.id;
}

/**
 * Completes a distributed application once its photos are on the server: when a distribution
 * photo is finalized, on its row or on the day's group activity, and when a distributed row
 * arrives with the photos it needs already in. The engine's automatic move runs its guards, so a
 * move whose photos are still missing or still on the phone simply does not happen yet; it posts
 * the cost to the budget.
 */
export class DistributionCompletion {
  constructor(private readonly engine: WorkflowEngine) {}

  /** A distribution photo of this activity has just been stored. */
  async photoArrived(tx: Tx, principal: Principal, activityId: string): Promise<void> {
    const activity = await tx.activity.findUnique({
      where: { id: activityId },
      select: { type: true, applicationId: true, outcome: true },
    });
    if (activity?.type !== 'distribution') return;
    // the alert about damaged goods says from now on that their photos have come
    if (activity.outcome === 'damaged')
      await tx.$executeRaw`
        UPDATE alerts SET details = details || '{"photosIn": true}'::jsonb
         WHERE kind = 'damaged_goods' AND subject_type = 'activity' AND subject_id = ${activityId}::uuid`;
    if (activity.applicationId) {
      await this.complete(tx, principal, [activity.applicationId]);
      return;
    }
    // the day's group photo serves every row of that day
    const rows = await tx.distribution.findMany({
      where: { groupActivityId: activityId },
      select: { activity: { select: { applicationId: true } } },
    });
    await this.complete(
      tx,
      principal,
      rows.flatMap((r) => (r.activity.applicationId ? [r.activity.applicationId] : [])),
    );
  }

  /**
   * Tries the completing move of each application that waits in implementation with its package
   * given; the people and then the applications are locked in one order, as every writer of a
   * person's applications takes them.
   */
  async complete(tx: Tx, principal: Principal, applicationIds: readonly string[]): Promise<void> {
    const ids = [...new Set(applicationIds)].sort();
    if (!ids.length) return;
    await lockApplications(tx, ids);
    const waiting = await tx.application.findMany({
      where: { id: { in: ids }, status: 'implementation', outcome: 'distributed' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of waiting) await this.engine.fire(tx, principal, id, PHOTOS_SYNCED);
  }
}
