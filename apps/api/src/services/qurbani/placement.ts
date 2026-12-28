import { uuidv7 } from '@css/shared';
import { type AnimalType, COW_SHARES, planPlacement, TOLD_STATES } from '@css/shared/qurbani';
import type { AccessService } from '../../access/service.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import type { Clock } from '../../core/clock.js';
import type { Tx } from '../../core/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { IdempotencyService } from '../../idempotency/idempotency.service.js';
import type { ProjectViewer } from '../projects.js';
import { donorSession } from './session.js';

/** What one press placed, and the donors it left because they have no count. */
export interface PlacementResult {
  placedDonors: number;
  /** The animals the press made. */
  cows: number;
  goats: number;
  /** The shares placed, a goat counting as one. */
  shares: number;
  needsCount: { id: string; name: string }[];
}

/**
 * The office's press that places the shares of every approved donor not yet placed, by the shared
 * planner: a donor's cow shares stay in one cow, later donors fill the cows whose donors were not
 * yet told, an animal emptied by a cancel is filled first, and a placed share never moves. One
 * press at a time per session, and once per Idempotency-Key.
 */
export class PlacementService {
  constructor(
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly idempotency: IdempotencyService,
    private readonly clock: Clock,
  ) {}

  async place(
    viewer: ProjectViewer,
    projectId: string,
    key: string | undefined,
  ): Promise<{ replay: boolean; result: PlacementResult }> {
    const outcome = await this.idempotency.runWithKey<PlacementResult & Prisma.JsonObject>(
      key,
      { userId: viewer.principal.userId, deviceSessionId: viewer.principal.sessionId },
      1,
      async (tx) => [
        (await this.run(tx, viewer, projectId)) as PlacementResult & Prisma.JsonObject,
      ],
      { requestHash: JSON.stringify([projectId]), timeout: 60_000 },
    );
    return { replay: outcome.replay, result: outcome.results[0]! };
  }

  private async run(tx: Tx, viewer: ProjectViewer, projectId: string): Promise<PlacementResult> {
    const me = viewer.principal.userId;
    await donorSession(tx, this.access, viewer, projectId, 'write');
    // the same lock as an import's confirm: the donors and the animals are read and written whole
    await tx.$queryRaw`SELECT 1 AS held FROM pg_advisory_xact_lock(hashtextextended(${`donors:${projectId}`}, 0))`;
    // a cancel or a count change locks its donor's row: the press waits for it and reads what it left
    await tx.$queryRaw`SELECT id FROM donors
       WHERE project_id = ${projectId}::uuid AND approval_status = 'approved'
         AND placed_at IS NULL AND cancelled_at IS NULL
       ORDER BY id FOR UPDATE`;
    const waiting = await tx.donor.findMany({
      where: { projectId, approvalStatus: 'approved', placedAt: null, cancelledAt: null },
      select: { id: true, name: true, cowShares: true, goatCount: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const toPlace = waiting.filter((d) => d.cowShares + d.goatCount > 0);
    const needsCount = waiting
      .filter((d) => d.cowShares + d.goatCount === 0)
      .map((d) => ({ id: d.id, name: d.name }));
    const result: PlacementResult = { placedDonors: 0, cows: 0, goats: 0, shares: 0, needsCount };
    if (toPlace.length) Object.assign(result, await this.write(tx, me, projectId, toPlace));
    // every press is recorded, also one that found nobody left to place
    await this.audit.record(tx, {
      action: 'animal.placement',
      entityType: 'project',
      entityId: projectId,
      new: {
        placedDonors: result.placedDonors,
        cows: result.cows,
        goats: result.goats,
        shares: result.shares,
        needsCount: needsCount.length,
      },
    });
    return result;
  }

  /** The animals and share rows of the plan, and the donors marked placed. */
  private async write(
    tx: Tx,
    me: string,
    projectId: string,
    toPlace: { id: string; cowShares: number; goatCount: number }[],
  ) {
    const existing = await tx.animal.findMany({
      where: { projectId },
      select: {
        id: true,
        type: true,
        number: true,
        flowState: true,
        animalSharesAnimal: { select: { shares: true } },
        // an animal whose donors were told once stays closed, also when it waits to be told again
        donorMessagesAnimal: {
          where: { kind: 'pre_notification' },
          take: 1,
          select: { id: true },
        },
      },
    });
    const plan = planPlacement(
      existing.map((a) => ({
        type: a.type as AnimalType,
        number: a.number,
        taken: a.animalSharesAnimal.reduce((sum, s) => sum + s.shares, 0),
        fillable:
          !(TOLD_STATES as readonly string[]).includes(a.flowState) &&
          a.donorMessagesAnimal.length === 0,
      })),
      toPlace.map((d) => ({ donorId: d.id, cowShares: d.cowShares, goats: d.goatCount })),
    );

    const ids = new Map(existing.map((a) => [`${a.type}-${a.number}`, a.id]));
    const made = plan.created.map((a) => ({
      id: uuidv7(),
      projectId,
      type: a.type,
      number: a.number,
      totalShares: a.type === 'cow' ? COW_SHARES : 1,
      createdBy: me,
      updatedBy: me,
    }));
    for (const a of made) ids.set(`${a.type}-${a.number}`, a.id);
    if (made.length) await tx.animal.createMany({ data: made });
    await tx.animalShare.createMany({
      data: plan.placements.map((p) => ({
        id: uuidv7(),
        animalId: ids.get(`${p.type}-${p.number}`)!,
        donorId: p.donorId,
        shares: p.shares,
        createdBy: me,
        updatedBy: me,
      })),
    });
    await tx.donor.updateMany({
      where: { id: { in: toPlace.map((d) => d.id) } },
      data: { placedAt: this.clock.now(), updatedBy: me },
    });

    return {
      placedDonors: toPlace.length,
      cows: made.filter((a) => a.type === 'cow').length,
      goats: made.filter((a) => a.type === 'goat').length,
      shares: plan.placements.reduce((sum, p) => sum + p.shares, 0),
    };
  }
}
