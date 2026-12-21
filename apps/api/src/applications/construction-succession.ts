import { uuidv7 } from '@css/shared';
import { NO_RECEIVER_RELATIONS, type SuccessionBody } from '@css/shared/construction';
import type { AccessService } from '../access/service.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { Clock } from '../core/clock.js';
import { assertIfMatch } from '../core/etag.js';
import type { PrismaService, Tx } from '../core/prisma.service.js';
import { ApiError } from '../i18n/api-error.js';
import { changeProfileStatus } from '../services/profile-status.js';
import { APPROVE_PERMISSION, type WorkflowEngine } from '../workflow/engine.js';
import type {
  ConstructionProgressService,
  HouseProgressView,
  ProgressCaller,
} from './construction-progress.js';
import { familyWhere, RELATIONSHIP_LIST } from './construction-receiver.js';

const NOT_BUILT = {
  name: 'not_built',
  from: ['implementation'],
  to: 'closed',
  texts: 'reason',
} as const;

const refused = (path: string) =>
  new ApiError('validation.failed', 422, undefined, [{ path, code: 'validation.option_unknown' }]);

/**
 * The decision on a house whose owner died or moved away while it was built
 * (docs/BUSINESS_RULES.md, "House construction"): whoever gives the project's final approval
 * names, with a reason, the member of the family who receives it, and the same application goes
 * on from its stage, or closes it as not built at no cost. The owner's profile takes the status the
 * decision gives; a later decision stands over the earlier ones, which stay in the history, and
 * changes the profile only when it corrects that status.
 */
export class ConstructionSuccessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly engine: WorkflowEngine,
    private readonly progress: ConstructionProgressService,
  ) {}

  async decide(
    caller: ProgressCaller,
    applicationId: string,
    ifMatch: string | undefined,
    body: SuccessionBody,
  ): Promise<HouseProgressView> {
    const actor = caller.principal.userId;
    await this.prisma.$transaction(async (tx) => {
      const house = await this.progress.lockedHouse(tx, caller, applicationId);
      if (!(await this.engine.mayApprove(tx, caller.principal, applicationId))) {
        this.access.denied(actor, APPROVE_PERMISSION, 'application');
        throw new ApiError('permission.denied', 403);
      }
      this.progress.assertInWork(house);
      assertIfMatch(ifMatch, house.updatedAt);
      const receiver =
        body.outcome === 'family_member'
          ? await this.receiverOf(tx, house.beneficiaryId, body)
          : null;
      const standing = await tx.constructionSuccession.findFirst({
        where: { applicationId },
        orderBy: { id: 'desc' },
        select: { status: true },
      });
      const now = this.clock.now();
      await tx.constructionSuccession.create({
        data: {
          id: uuidv7(),
          applicationId,
          status: body.status,
          outcome: body.outcome,
          familyMemberId: body.familyMemberId ?? null,
          receiverName: receiver?.name ?? null,
          relationshipCode: receiver?.relationshipCode ?? null,
          reason: body.reason,
          decidedAt: now,
          decidedBy: actor,
          createdBy: actor,
          updatedBy: actor,
        },
      });
      if (house.beneficiaryId && standing?.status !== body.status)
        await changeProfileStatus(tx, this.audit, {
          beneficiaryId: house.beneficiaryId,
          status: body.status,
          reason: body.reason,
          actorUserId: actor,
        });
      await this.audit.record(tx, {
        action: 'house.succession_decided',
        entityType: 'application',
        entityId: applicationId,
        new: {
          status: body.status,
          outcome: body.outcome,
          familyMemberId: body.familyMemberId ?? null,
          receiver: receiver?.name ?? null,
          relationshipCode: receiver?.relationshipCode ?? null,
        },
        reason: body.reason,
      });
      if (body.outcome === 'not_built')
        await this.engine.move(tx, caller.principal, applicationId, NOT_BUILT, {
          reason: body.reason,
        });
      else
        await tx.application.update({
          where: { id: applicationId },
          data: { updatedAt: now, updatedBy: actor },
        });
    });
    return this.progress.readBack(caller.principal, applicationId);
  }

  /** The receiver as the decision keeps them, so a later change of the list changes no decision. */
  private async receiverOf(
    tx: Tx,
    beneficiaryId: string | null,
    { familyMemberId, name, relationshipCode }: SuccessionBody,
  ): Promise<{ name: string; relationshipCode: string | null }> {
    if (familyMemberId) {
      const member = beneficiaryId
        ? await tx.beneficiaryFamilyMember.findFirst({
            where: { id: familyMemberId, ...familyWhere(beneficiaryId) },
            select: { name: true, relationshipCode: true },
          })
        : null;
      if (!member) throw refused('familyMemberId');
      return member;
    }
    const listed = await tx.referenceList.count({
      where: { listKey: RELATIONSHIP_LIST, code: relationshipCode!, active: true },
    });
    if (!listed || NO_RECEIVER_RELATIONS.includes(relationshipCode!))
      throw refused('relationshipCode');
    return { name: name!, relationshipCode: relationshipCode! };
  }
}
