import { NOTIFICATION_TEMPLATES } from '@css/shared';
import { formatDate } from '@css/shared/format';
import type { Bilingual, NotificationParam } from '@css/shared/i18n';
import type { Tx } from '../core/prisma.service.js';
import { bilingualText } from './account-events.js';
import { MONITORING, type RecipientRule } from './recipients.js';
import type { NotificationService } from './service.js';

type LifecycleKey = 'project_activated' | 'project_closing' | 'project_closed' | 'project_reopened';

/** The roles told of an alert wherever it lies: the three of the department, and the PMs. */
const ALERT_ROLES: readonly string[] = [...MONITORING, 'program_manager'];

/** A monitoring alert that opened, as its notice needs it. */
export interface RaisedAlert {
  /** The alert's kind, which is the notice's key. */
  kind: string;
  projectId: string;
  alertId: string;
  /** The place the alert lies in; none for an alert about the whole session. */
  locationId: string | null;
  /** The session's areas at that place or around it. */
  areas: readonly string[];
  /** The numbers the notice may name: a count, the days, a percentage. */
  figures: Readonly<Record<string, number>>;
  /** The person whose action raised it; nobody for the daily scan. */
  actorId: string | null;
}

/**
 * The project, assignment and consent events of the notification matrix
 * (docs/architecture/NOTIFICATIONS.md, projects, assignment and consent), published inside the
 * transaction of the business write. Entries name the project and link to it, never a person.
 */
export class ProjectEvents {
  constructor(private readonly notifications: NotificationService) {}

  private async projectName(tx: Tx, projectId: string): Promise<Bilingual> {
    const p = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { nameBn: true, nameEn: true },
    });
    return { bn: p.nameBn, en: p.nameEn };
  }

  /** The later steps reach the people working on a project; the activation has its own. */
  async lifecycle(
    tx: Tx,
    key: Exclude<LifecycleKey, 'project_activated'>,
    projectId: string,
    actorId: string,
  ): Promise<void> {
    await this.publishLifecycle(tx, key, projectId, actorId, { volunteers: true });
  }

  /**
   * An activated project reaches the RPMs of every area and its staff. Its volunteers were
   * assigned while it was a draft they could not see, so none has answered its rules yet: each is
   * now asked for the consent instead.
   */
  async activated(tx: Tx, projectId: string, actorId: string): Promise<void> {
    await this.publishLifecycle(tx, 'project_activated', projectId, actorId, {
      rpms: true,
      volunteers: false,
    });
    const waiting = await tx.projectVolunteer.findMany({
      where: { projectId, endedAt: null, consentStatus: 'pending' },
      select: { volunteerId: true },
    });
    await this.assigned(
      tx,
      projectId,
      waiting.map((w) => w.volunteerId),
      actorId,
    );
  }

  private async publishLifecycle(
    tx: Tx,
    key: LifecycleKey,
    projectId: string,
    actorId: string,
    reach: { rpms?: boolean; volunteers: boolean },
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key,
      recipients: [
        {
          project: {
            projectId,
            rpms: reach.rpms ?? false,
            staff: true,
            volunteers: reach.volunteers,
          },
        },
      ],
      // the reason of a reopening stays on the project page: this entry reaches everyone on it
      params: { project_name: await this.projectName(tx, projectId), projectId },
      about: projectId,
      actorId,
    });
  }

  /** `newDate` as yyyy-mm-dd; shown as dd-mm-yyyy. */
  async deadlineExtended(
    tx: Tx,
    projectId: string,
    newDate: string,
    actorId: string,
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'deadline_extended',
      recipients: [{ project: { projectId, rpms: true, volunteers: true } }],
      params: {
        project_name: await this.projectName(tx, projectId),
        new_date: formatDate(`${newDate}T00:00:00Z`),
        projectId,
      },
      about: projectId,
      actorId,
    });
  }

  /** Volunteers assigned to a project, waiting for their consent: in the app only. */
  async assigned(
    tx: Tx,
    projectId: string,
    volunteerIds: readonly string[],
    actorId: string,
  ): Promise<void> {
    await this.toVolunteers(tx, 'project_assignment', projectId, volunteerIds, actorId);
  }

  /** Members a main volunteer added to their team on a project. */
  async teamMembersAdded(
    tx: Tx,
    projectId: string,
    volunteerIds: readonly string[],
    actorId: string,
  ): Promise<void> {
    await this.toVolunteers(tx, 'team_member_added', projectId, volunteerIds, actorId);
  }

  private async toVolunteers(
    tx: Tx,
    key: 'project_assignment' | 'team_member_added',
    projectId: string,
    volunteerIds: readonly string[],
    actorId: string,
  ): Promise<void> {
    const volunteers = await tx.volunteer.findMany({
      where: { id: { in: [...volunteerIds] } },
      select: { userId: true },
    });
    if (!volunteers.length) return;
    await this.notifications.publish(tx, {
      key,
      recipients: volunteers.map((v) => ({ user: v.userId })),
      params: { project_name: await this.projectName(tx, projectId), projectId },
      about: projectId,
      actorId,
    });
  }

  /**
   * Packages sent to a volunteer: the volunteer alone, in the app. Each dispatch is its own entry,
   * since each names its own number of packages.
   */
  async packageSent(
    tx: Tx,
    dispatchId: string,
    projectId: string,
    volunteerUserId: string,
    quantity: number,
    actorId: string,
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'package_sent',
      recipients: [{ user: volunteerUserId }],
      params: { project_name: await this.projectName(tx, projectId), quantity, projectId },
      about: dispatchId,
      actorId,
    });
  }

  /** Houses were given to a paid volunteer or a Local দায়ী: the person hears how many, once a request. */
  async housesGiven(
    tx: Tx,
    input: { projectId: string; userId: string; count: number; about: string; actorId: string },
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'workers_assigned',
      recipients: [{ user: input.userId }],
      params: {
        project_name: await this.projectName(tx, input.projectId),
        quantity: input.count,
        projectId: input.projectId,
      },
      about: `${input.userId}:${input.about}`,
      actorId: input.actorId,
    });
  }

  /** Qurbani animals given to a volunteer: the volunteer is told once a request, with the number. */
  async animalsGiven(
    tx: Tx,
    input: { projectId: string; userId: string; count: number; about: string; actorId: string },
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'animal_allocated',
      recipients: [{ user: input.userId }],
      params: {
        project_name: await this.projectName(tx, input.projectId),
        quantity: input.count,
        projectId: input.projectId,
      },
      about: `${input.userId}:${input.about}`,
      actorId: input.actorId,
    });
  }

  /** The office asked for another visit of an application: its volunteer is told. */
  async visitRequested(
    tx: Tx,
    input: { projectId: string; userId: string; about: string; actorId: string },
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'visit_requested',
      recipients: [{ user: input.userId }],
      params: {
        project_name: await this.projectName(tx, input.projectId),
        projectId: input.projectId,
      },
      about: input.about,
      actorId: input.actorId,
    });
  }

  /** A volunteer confirmed a dispatch: the RPMs of the volunteer's area and the sender. */
  async packageReceived(
    tx: Tx,
    dispatchId: string,
    projectId: string,
    regionLocationId: string,
    senderId: string,
    quantity: number,
    actorId: string,
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'package_received',
      recipients: [{ project: { projectId, rpms: true, regionLocationId } }, { user: senderId }],
      params: { project_name: await this.projectName(tx, projectId), quantity, projectId },
      about: dispatchId,
      actorId,
    });
  }

  /**
   * A death or relocation reported on the distribution day: the officials who may decide it on
   * the application, the area's RPMs and Project Executives first, the program's PMs where the
   * area has neither, and the oversight roles where the program has no PM, so no report goes
   * unheard. The writer is never told of their own report.
   */
  async distributionReport(
    tx: Tx,
    activityId: string,
    projectId: string,
    applicationId: string,
    actorId: string,
  ): Promise<void> {
    const deciders = (roles: readonly string[]) => ({
      holders: {
        permission: 'beneficiary.status.confirm',
        entity: 'application' as const,
        target: { applicationId },
        withoutGlobalRoles: true,
        roles,
      },
    });
    await this.notifications.publish(tx, {
      key: 'distribution_report',
      recipients: [
        {
          firstOf: [
            [deciders(['regional_program_manager', 'project_executive'])],
            [deciders(['program_manager'])],
            [{ roles: MONITORING }],
          ],
        },
      ],
      params: { project_name: await this.projectName(tx, projectId), projectId, applicationId },
      about: activityId,
      actorId,
    });
  }

  /**
   * A monitoring alert that opened (its kind is the notice's key). Told are those who may read it:
   * the Admins, the Department Head, the Monitoring Team and the PMs who hold the monitoring on
   * the session, and for an alert that lies in an area the RPMs of the session's areas around it.
   * Budget use is told only to those of the first group who may see the session's budget. The
   * entry names the session, the area and the figures, never a person, and each alert is its own
   * entry. A notice whose text would lack a value is a defect of the caller and fails the raise.
   */
  async alertRaised(tx: Tx, alert: RaisedAlert): Promise<void> {
    const { kind, projectId } = alert;
    const everywhere: RecipientRule = { roles: ALERT_ROLES };
    const recipients: RecipientRule[] =
      kind === 'budget_use'
        ? [{ holding: { permission: 'budget.view', projectId, of: [everywhere] } }]
        : [
            {
              holding: {
                permission: 'monitoring.view',
                projectId,
                of: [
                  everywhere,
                  ...alert.areas.map((regionLocationId) => ({
                    project: { projectId, rpms: true, regionLocationId },
                  })),
                ],
              },
            },
          ];
    const params: Record<string, NotificationParam> = {
      ...alert.figures,
      project_name: await this.projectName(tx, projectId),
      projectId,
    };
    if (alert.locationId) {
      const place = await tx.location.findUniqueOrThrow({
        where: { id: alert.locationId },
        select: { nameBn: true, nameEn: true },
      });
      params.region_name = { bn: place.nameBn, en: place.nameEn };
    }
    const template = NOTIFICATION_TEMPLATES.find((t) => t.key === kind);
    const missing = (template?.variables ?? []).filter((name) => !Object.hasOwn(params, name));
    if (missing.length) throw new Error(`alert ${kind}: no value for ${missing.join(', ')}`);
    await this.notifications.publish(tx, {
      key: kind,
      recipients,
      params,
      about: alert.alertId,
      actorId: alert.actorId,
    });
  }

  /** A volunteer answered the project's rules: the RPMs of the volunteer's area. */
  async consentResult(
    tx: Tx,
    projectId: string,
    regionLocationId: string | null,
    accepted: boolean,
    actorId: string,
  ): Promise<void> {
    // an answer without a known area tells nobody rather than every RPM of the project
    if (!regionLocationId) return;
    await this.notifications.publish(tx, {
      key: 'project_consent_result',
      recipients: [{ project: { projectId, rpms: true, regionLocationId } }],
      params: {
        project_name: await this.projectName(tx, projectId),
        result: bilingualText(
          accepted
            ? 'common.notification.consent_accepted'
            : 'common.notification.consent_declined',
        ),
        projectId,
      },
      // the answers of one kind within 15 minutes are counted on one entry
      about: `${projectId}:${accepted ? 'accepted' : 'declined'}`,
      actorId,
    });
  }

  /** The extra permissions of a person on one project were set. */
  async grantsChanged(
    tx: Tx,
    projectId: string,
    userId: string,
    count: number,
    actorId: string,
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'project_grant_changed',
      recipients: [{ user: userId }],
      params: {
        project_name: await this.projectName(tx, projectId),
        summary: bilingualText('common.notification.project_permissions', { count }),
        projectId,
      },
      about: `${projectId}:${userId}`,
      actorId,
    });
  }
}
