import { ISSUE_ENTITY } from '@css/shared/issues';
import type { Tx } from '../core/prisma.service.js';
import type { RecipientRule } from './recipients.js';
import type { NotificationService } from './service.js';

/** What a notice about an issue needs of it. */
export interface IssueRef {
  id: string;
  projectId: string;
  applicationId: string | null;
  raisedBy: string;
  assignedTo?: string | null;
}

/** The officials of the regions who take up an issue. */
const OFFICE = ['regional_program_manager', 'project_executive'] as const;

/**
 * The events of the issue log (docs/architecture/NOTIFICATIONS.md, projects), published in the
 * transaction of the step. A notice names the project and the application number, never the
 * beneficiary, the description or the solution, and links to the issue.
 */
export class IssueEvents {
  constructor(private readonly notifications: NotificationService) {}

  /** A new issue: the RPM and the Executives who reach it, and the project's Procurement Team. */
  async raised(tx: Tx, issue: IssueRef, actorId: string): Promise<void> {
    await this.publish(
      tx,
      'issue_raised',
      issue,
      [...this.office(issue), { project: { projectId: issue.projectId, procurement: true } }],
      actorId,
    );
  }

  /** The person an issue was given to. */
  async assigned(tx: Tx, issue: IssueRef, assigneeId: string, actorId: string): Promise<void> {
    await this.publish(tx, 'issue_assigned', issue, [{ user: assigneeId }], actorId);
  }

  /** A solution reaches everyone who took a part in the issue. */
  async resolved(tx: Tx, issue: IssueRef, actorId: string): Promise<void> {
    await this.publish(tx, 'issue_resolved', issue, await this.followers(tx, issue), actorId);
  }

  /**
   * An issue opened again reaches everyone who took a part in it, its holder among them; with no
   * holder it waits for the office as a new one does.
   */
  async reopened(tx: Tx, issue: IssueRef, actorId: string): Promise<void> {
    await this.publish(
      tx,
      'issue_reopened',
      issue,
      [...(await this.followers(tx, issue)), ...(issue.assignedTo ? [] : this.office(issue))],
      actorId,
    );
  }

  private office(issue: IssueRef): RecipientRule[] {
    // an issue without a house lies in no area, so every area's office may take it up
    return issue.applicationId
      ? [
          {
            holders: {
              permission: 'issue.assign',
              entity: 'application',
              target: { applicationId: issue.applicationId },
              roles: OFFICE,
            },
          },
        ]
      : [{ project: { projectId: issue.projectId, rpms: true, executives: true } }];
  }

  /** The raiser, the holder and whoever took a step of it, while they still work on the project. */
  private async followers(tx: Tx, issue: IssueRef): Promise<RecipientRule[]> {
    const steps = await tx.auditLog.findMany({
      where: { entityType: ISSUE_ENTITY, entityId: issue.id, actorUserId: { not: null } },
      select: { actorUserId: true },
    });
    const ids = new Set([issue.raisedBy, issue.assignedTo, ...steps.map((s) => s.actorUserId)]);
    return [
      {
        holding: {
          permission: 'issue.view',
          projectId: issue.projectId,
          of: [...ids].flatMap((user) => (user ? [{ user }] : [])),
        },
      },
    ];
  }

  private async publish(
    tx: Tx,
    key: string,
    issue: IssueRef,
    recipients: RecipientRule[],
    actorId: string,
  ): Promise<void> {
    const { project, application } = await tx.issue.findUniqueOrThrow({
      where: { id: issue.id },
      select: {
        project: { select: { nameBn: true, nameEn: true } },
        application: { select: { appNo: true } },
      },
    });
    await this.notifications.publish(tx, {
      key,
      recipients,
      params: {
        project_name: { bn: project.nameBn, en: project.nameEn },
        app_no: application?.appNo ?? '-',
        issueId: issue.id,
        projectId: issue.projectId,
      },
      about: issue.id,
      actorId,
    });
  }
}
