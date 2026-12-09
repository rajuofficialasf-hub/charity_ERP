import type { Tx } from '../core/prisma.service.js';
import { MONITORING, type RecipientRule } from './recipients.js';
import type { NotificationService } from './service.js';

/**
 * Every new report counts into one entry of each reader's inbox while it is unread (15 minutes),
 * so a person who sends many reports fills nobody's inbox.
 */
const NEW_REPORTS = 'all';

/**
 * The events of the problem reports (docs/architecture/NOTIFICATIONS.md, problem reports),
 * published in the transaction of the write. A notice carries only its link, never the text of
 * the report or of its resolution.
 */
export class ProblemReportEvents {
  constructor(private readonly notifications: NotificationService) {}

  /**
   * A new report reaches the central team, and a volunteer's also the RPMs whose reach takes the
   * volunteer; an official's report reaches the central team alone.
   */
  async reported(
    tx: Tx,
    report: { id: string; reporterId: string; volunteerId: string | null },
  ): Promise<void> {
    const recipients: RecipientRule[] = [{ roles: MONITORING }];
    if (report.volunteerId)
      recipients.push({
        holders: {
          permission: 'problem_report.view',
          entity: 'volunteer',
          target: { volunteerId: report.volunteerId },
          withoutGlobalRoles: true,
        },
      });
    await this.notifications.publish(tx, {
      key: 'problem_report_new',
      recipients,
      params: {},
      about: NEW_REPORTS,
      actorId: report.reporterId,
    });
  }

  /** The reporter hears that their report was resolved. */
  async resolved(
    tx: Tx,
    report: { id: string; reporterId: string },
    actorId: string,
  ): Promise<void> {
    await this.notifications.publish(tx, {
      key: 'problem_report_resolved',
      recipients: [{ user: report.reporterId }],
      params: {},
      about: report.id,
      actorId,
    });
  }
}
