import { uuidv7 } from '@css/shared';
import type { Tx } from '../core/prisma.service.js';
import type { ProjectEvents } from '../notifications/project-events.js';

/**
 * The monitoring alerts of the distribution workflow: each kind is also the key of the notice
 * that tells the Monitoring Team and the project's PM.
 */
export const ALERT_KINDS = [
  'damaged_goods',
  'stock_shortage',
  'stock_unbalanced',
  'distribution_without_photo',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

const SEVERITY: Readonly<Record<AlertKind, 'warning' | 'critical'>> = {
  damaged_goods: 'warning',
  stock_shortage: 'warning',
  stock_unbalanced: 'critical',
  distribution_without_photo: 'warning',
};

/** What an alert can be about: the whole session, a distribution row, an area or a volunteer. */
export type AlertSubjectType = 'project' | 'activity' | 'area' | 'volunteer';

const isAlertKind = (kind: string): kind is AlertKind =>
  (ALERT_KINDS as readonly string[]).includes(kind);

export interface AlertInput {
  kind: AlertKind;
  projectId: string;
  /** What the alert is about; one alert of a kind stays open per subject of a session. */
  subject: { type: AlertSubjectType; id: string };
  /** The area the subject lies in; left out only for an alert about the whole session. */
  locationId?: string;
  details?: Record<string, unknown>;
  actorId: string;
}

/**
 * Raises monitoring alerts inside the transaction of the event that causes them. An alert of the
 * same kind still open on the same subject of the session absorbs the repeat (the database's
 * partial unique index decides it), so a second shortage on a project neither writes a row nor
 * tells anyone again. The database refuses an alert about anything narrower than the session
 * that names no area.
 */
export class AlertsService {
  constructor(private readonly events: ProjectEvents) {}

  /** Writes the alert and tells its readers; answers false when an open one absorbed it. */
  async raise(tx: Tx, input: AlertInput): Promise<boolean> {
    const id = uuidv7();
    const details = JSON.stringify(input.details ?? {});
    const written = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO alerts (id, kind, severity, project_id, subject_type, subject_id, location_id,
                          details)
      VALUES (${id}::uuid, ${input.kind}, ${SEVERITY[input.kind]}, ${input.projectId}::uuid,
              ${input.subject.type}, ${input.subject.id}::uuid,
              ${input.locationId ?? null}::uuid, ${details}::jsonb)
      ON CONFLICT (kind, project_id, subject_type, subject_id) WHERE status <> 'resolved'
      DO NOTHING
      RETURNING id`;
    if (!written.length) return false;
    await this.events.alertRaised(tx, input.kind, input.projectId, id, input.actorId);
    return true;
  }

  /** The alert a workflow move names, about the project of the application that moved. */
  async raiseForApplication(
    tx: Tx,
    kind: string,
    applicationId: string,
    actorId: string,
  ): Promise<void> {
    // a template naming a kind this service does not know is a defect of the template
    if (!isAlertKind(kind)) throw new Error(`unknown alert kind ${kind}`);
    const { projectId } = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { projectId: true },
    });
    await this.raise(tx, { kind, projectId, subject: { type: 'project', id: projectId }, actorId });
  }
}
