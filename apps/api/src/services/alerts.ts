import { uuidv7 } from '@css/shared';
import type { Tx } from '../core/prisma.service.js';
import type { ProjectEvents } from '../notifications/project-events.js';

/**
 * The monitoring alerts: the four of the distribution workflow, raised by the event that causes
 * them, and the seven the daily scan opens and counts. Each kind is also the key of the notice
 * that tells its readers once, when the alert opens.
 */
export const ALERT_KINDS = [
  'damaged_goods',
  'stock_shortage',
  'stock_unbalanced',
  'distribution_without_photo',
  'review_waiting',
  'approval_waiting',
  'inactive_volunteers',
  'photos_missing',
  'stock_difference',
  'identity_attempts',
  'budget_use',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

const SEVERITY: Readonly<Record<AlertKind, 'info' | 'warning' | 'critical'>> = {
  damaged_goods: 'warning',
  stock_shortage: 'warning',
  stock_unbalanced: 'critical',
  distribution_without_photo: 'warning',
  review_waiting: 'warning',
  approval_waiting: 'warning',
  inactive_volunteers: 'info',
  photos_missing: 'warning',
  stock_difference: 'warning',
  identity_attempts: 'warning',
  budget_use: 'warning',
};

/** What an alert can be about: the whole session, a distribution row, an area or a volunteer. */
export type AlertSubjectType = 'project' | 'activity' | 'area' | 'volunteer';

/** The numbers of an alert's details its notice may name. */
const FIGURES = ['count', 'days', 'percent'] as const;

/**
 * The kinds a workflow move may raise about its application: an event of the distribution day.
 * The other kinds need figures only the daily scan or the close of a session can give.
 */
export const MOVE_ALERT_KINDS = ['damaged_goods', 'stock_shortage'] as const;
type MoveAlertKind = (typeof MOVE_ALERT_KINDS)[number];

const isMoveAlertKind = (kind: string): kind is MoveAlertKind =>
  (MOVE_ALERT_KINDS as readonly string[]).includes(kind);

/**
 * The kinds whose cause can end, which the daily scan closes once it has: nothing waits that long
 * any more, the volunteer worked again, the photos arrived, the account balances, the budget use
 * fell. Every other kind is about something that happened and stays open until a person closes it.
 */
export const SYSTEM_CLOSED_KINDS = [
  'review_waiting',
  'approval_waiting',
  'inactive_volunteers',
  'photos_missing',
  'stock_difference',
  'budget_use',
] as const satisfies readonly AlertKind[];

export interface AlertInput {
  kind: AlertKind;
  projectId: string;
  /** What the alert is about; one alert of a kind stays open per subject of a session. */
  subject: { type: AlertSubjectType; id: string };
  /** The area the subject lies in; left out only for an alert about the whole session. */
  locationId?: string;
  /** What the alert found; its `count`, `days` and `percent` are the figures of its notice. */
  details?: Record<string, unknown>;
  /** The person whose action raised the alert; nobody for the daily scan. */
  actorId?: string;
}

function figuresOf(details: Record<string, unknown>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(details).filter(
      (entry): entry is [string, number] =>
        (FIGURES as readonly string[]).includes(entry[0]) &&
        typeof entry[1] === 'number' &&
        Number.isFinite(entry[1]),
    ),
  );
}

/**
 * The areas of a session at a location or around it, the narrowest first: an alert in a union is
 * also the business of the RPM whose area is its district or its division.
 */
async function areasAround(tx: Tx, projectId: string, locationId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE up(id, parent_id, depth) AS (
      SELECT l.id, l.parent_id, 0 FROM locations l WHERE l.id = ${locationId}::uuid
      UNION ALL
      SELECT l.id, l.parent_id, up.depth + 1 FROM up JOIN locations l ON l.id = up.parent_id
    )
    SELECT up.id FROM up
     WHERE EXISTS (SELECT 1 FROM project_areas a
                    WHERE a.project_id = ${projectId}::uuid AND a.location_id = up.id)
     ORDER BY up.depth`;
  return rows.map((r) => r.id);
}

/**
 * Raises monitoring alerts inside the transaction of the event that causes them. An alert of the
 * same kind still open on the same subject of the session absorbs the repeat (the database's
 * partial unique index decides it), so a second shortage in an area neither writes a row nor
 * tells anyone again. The database refuses an alert about anything narrower than the session
 * that names no area.
 */
export class AlertsService {
  constructor(private readonly events: ProjectEvents) {}

  /** Writes the alert and tells its readers; answers false when an open one absorbed it. */
  async raise(tx: Tx, input: AlertInput): Promise<boolean> {
    const id = uuidv7();
    const details = input.details ?? {};
    const written = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO alerts (id, kind, severity, project_id, subject_type, subject_id, location_id,
                          details)
      VALUES (${id}::uuid, ${input.kind}, ${SEVERITY[input.kind]}, ${input.projectId}::uuid,
              ${input.subject.type}, ${input.subject.id}::uuid,
              ${input.locationId ?? null}::uuid, ${JSON.stringify(details)}::jsonb)
      ON CONFLICT (kind, project_id, subject_type, subject_id) WHERE status <> 'resolved'
      DO NOTHING
      RETURNING id`;
    if (!written.length) return false;
    await this.events.alertRaised(tx, {
      kind: input.kind,
      projectId: input.projectId,
      alertId: id,
      locationId: input.locationId ?? null,
      areas: input.locationId ? await areasAround(tx, input.projectId, input.locationId) : [],
      figures: figuresOf(details),
      actorId: input.actorId ?? null,
    });
    return true;
  }

  /**
   * Brings what an open alert found, and the area it lies in, up to date: a volunteer whose
   * assignment moved takes their alert along, so the readers of the new area find it. Writes, and
   * answers true, only when something changed, so an alert that stands as it stood keeps the time
   * of its last change (the table's trigger moves it with every write).
   */
  async refresh(
    tx: Tx,
    alertId: string,
    found: { details: Record<string, unknown>; locationId?: string | null },
  ): Promise<boolean> {
    const details = JSON.stringify(found.details);
    const place = found.locationId ?? null;
    const written = await tx.$executeRaw`
      UPDATE alerts SET details = ${details}::jsonb, location_id = ${place}::uuid
       WHERE id = ${alertId}::uuid AND status <> 'resolved'
         AND (details <> ${details}::jsonb OR location_id IS DISTINCT FROM ${place}::uuid)`;
    return written > 0;
  }

  /**
   * Closes an open alert whose cause has ended. Nobody closed it, so it names no person and no
   * comment; an alert of a kind only a person closes is left as it is.
   */
  async resolveBySystem(tx: Tx, alertId: string, at: Date): Promise<boolean> {
    const written = await tx.$executeRaw`
      UPDATE alerts SET status = 'resolved', resolved_at = ${at}
       WHERE id = ${alertId}::uuid AND status <> 'resolved'
         AND kind = ANY(${[...SYSTEM_CLOSED_KINDS]}::text[])`;
    return written > 0;
  }

  /**
   * The area of a session an application lies in: the narrowest area the session names around
   * the application's union, or its division where the session names none.
   */
  async areaOf(
    tx: Tx,
    application: { projectId: string; regionLocationId: string; unionId: string },
  ): Promise<string> {
    const [narrowest] = await areasAround(tx, application.projectId, application.unionId);
    return narrowest ?? application.regionLocationId;
  }

  /** The alert a workflow move names, about the area of the application that moved. */
  async raiseForApplication(
    tx: Tx,
    kind: string,
    applicationId: string,
    actorId: string,
  ): Promise<void> {
    // a template naming a kind no move can raise is a defect of the template
    if (!isMoveAlertKind(kind)) throw new Error(`no workflow move raises the alert ${kind}`);
    const application = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { projectId: true, regionLocationId: true, unionId: true },
    });
    const areaId = await this.areaOf(tx, application);
    await this.raise(tx, {
      kind,
      projectId: application.projectId,
      subject: { type: 'area', id: areaId },
      locationId: areaId,
      actorId,
    });
  }
}
