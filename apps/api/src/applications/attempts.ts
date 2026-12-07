import { uuidv7 } from '@css/shared';
import type { Logger } from 'pino';
import type { Principal } from '../auth/principal.js';
import type { Clock } from '../core/clock.js';
import { isUniqueViolationOf } from '../core/db-errors.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';

const ALREADY_APPLIED = 'beneficiary.already_applied';

/** The refusal of a second application of one person in a session. */
export const alreadyApplied = (): ApiError => new ApiError(ALREADY_APPLIED, 409);

/**
 * A write refused because its person already has an application in the session: the service's
 * own refusal, or the index that holds one live application of a person per session. Any other
 * refusal of the database is not about a person.
 */
export const isSecondApplication = (error: unknown): boolean =>
  (error instanceof ApiError && error.code === ALREADY_APPLIED) ||
  isUniqueViolationOf(error, 'applications_project_id_beneficiary_id_key');

/** An entry a volunteer tried for a person the session already knows. */
interface Entry {
  projectId: string;
  /** The volunteer the entry belongs to: the lead for a team member. */
  volunteerId: string | null;
  /** The profile concerned; an attempt nobody can be named for is not kept. */
  beneficiaryId: string | null;
  /** The entry's own id from the device: the same entry tried again is the same attempt. */
  clientUuid: string | null;
}

/**
 * The attempts on a known identity, kept for the monitoring: an application a volunteer tried for
 * a person who already has one in the session, or an entry taken offline that waits because its
 * number is known under another name. A row names the profile and never an identity number. The
 * refusal's own transaction has rolled back by then, so each row is a write of its own, and a
 * failed write never changes the answer of the request: it is logged and the request goes on.
 * Only a volunteer's entry counts; an official's is the office's own work.
 */
export class IdentityAttempts {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  /** A new entry that was refused, or held for the office. */
  async record(principal: Principal, kind: 'refused' | 'held', entry: Entry): Promise<void> {
    if (principal.kind !== 'volunteer' || !entry.volunteerId || !entry.beneficiaryId) return;
    try {
      // an entry already on record stays as it is
      await this.prisma.identityAttempt.createMany({
        data: [
          {
            id: uuidv7(),
            projectId: entry.projectId,
            volunteerId: entry.volunteerId,
            actorUserId: principal.userId,
            beneficiaryId: entry.beneficiaryId,
            kind,
            clientUuid: entry.clientUuid,
            createdAt: this.clock.now(),
          },
        ],
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.warn(
        { err: error, projectId: entry.projectId, volunteerId: entry.volunteerId, kind },
        'identity attempt not recorded',
      );
    }
  }

  /**
   * A refused save or send of an application that exists: the person the refused write named, or
   * the one the application is bound to.
   */
  async refusedOn(
    principal: Principal,
    applicationId: string,
    beneficiaryId: string | null,
  ): Promise<void> {
    if (principal.kind !== 'volunteer') return;
    try {
      const app = await this.prisma.application.findUnique({
        where: { id: applicationId },
        select: { projectId: true, ownerVolunteerId: true, beneficiaryId: true, clientUuid: true },
      });
      if (!app) return;
      await this.record(principal, 'refused', {
        projectId: app.projectId,
        volunteerId: app.ownerVolunteerId,
        beneficiaryId: beneficiaryId ?? app.beneficiaryId,
        clientUuid: app.clientUuid,
      });
    } catch (error) {
      this.logger.warn({ err: error, applicationId }, 'identity attempt not recorded');
    }
  }
}
