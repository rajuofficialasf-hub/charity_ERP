import { createHash } from 'node:crypto';
import {
  type AnimalAllocation,
  type AnimalFlowState,
  type AnimalType,
  GOATS_PER_VOLUNTEER,
} from '@css/shared/qurbani';
import { volunteerWhere } from '../../access/scope.js';
import type { AccessService } from '../../access/service.js';
import { WORKING_ASSIGNMENT } from '../../access/effective.js';
import { blockedAmong, workingIn } from '../../applications/work-assignments.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import type { Principal } from '../../auth/principal.js';
import { boundedRead } from '../../core/bounded-read.js';
import type { Clock } from '../../core/clock.js';
import { isAnimalReassignment } from '../../core/db-errors.js';
import type { PrismaService, Tx } from '../../core/prisma.service.js';
import { ApiError } from '../../i18n/api-error.js';
import type { ProjectEvents } from '../../notifications/project-events.js';
import type { ProjectViewer } from '../projects.js';
import { ANIMAL_SELECT, type AnimalView, animalViewOf } from './animals.js';
import { donorSession } from './session.js';

/** The photos of an animal, in the order they are taken. */
const PHOTO_KINDS = ['animal', 'meat', 'packet'] as const;
/** Once its photos went to the donors an animal stays with its volunteer. */
const PHOTOS_GONE: readonly AnimalFlowState[] = ['photos_sent', 'voucher'];

/** What one allocation request left: the animals asked for, and a warning per cow not full. */
export interface AllocationResult {
  animals: AnimalView[];
  warnings: { animalId: string; type: AnimalType; number: number; free: number }[];
}

/** One of a volunteer's own animals as their phone reads it: never a donor. */
export interface OwnAnimalView {
  id: string;
  type: AnimalType;
  number: number;
  totalShares: number;
  taken: number;
  state: AnimalFlowState;
  spot: AnimalView['spot'];
  photos: (typeof PHOTO_KINDS)[number][];
  missingPhotos: (typeof PHOTO_KINDS)[number][];
}

/**
 * The animals of a Qurbani session given to a volunteer who takes part in it, with the spot of the
 * Qurbani, and the cancel of an allocation. An animal held by one volunteer goes to no other until
 * its allocation is cancelled (the database refuses it too), a volunteer holds at most four goats
 * beside any number of cows, and an allocation is cancelled only until the animal's photos went to
 * its donors. An animal whose donors were told goes back to wait for its message, without the
 * photos taken before.
 */
export class AllocationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
    private readonly events: ProjectEvents,
    private readonly clock: Clock,
  ) {}

  async give(
    viewer: ProjectViewer,
    projectId: string,
    userId: string,
    body: AnimalAllocation,
  ): Promise<AllocationResult> {
    const me = viewer.principal.userId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await donorSession(tx, this.access, viewer, projectId, 'write');
        const volunteerId = await this.taker(tx, viewer, projectId, userId);
        await checkSpot(tx, body.spot);
        const ids = [...body.animalIds].sort();
        await tx.$queryRaw`SELECT id FROM animals
           WHERE id = ANY(${ids}::uuid[]) AND project_id = ${projectId}::uuid
           ORDER BY id FOR UPDATE`;
        const asked = await tx.animal.findMany({
          where: { id: { in: ids }, projectId },
          select: {
            id: true,
            type: true,
            flowState: true,
            assignedVolunteerId: true,
            spotDistrictId: true,
            spotUpazilaId: true,
            spotUnionId: true,
          },
        });
        if (asked.length !== ids.length) throw new ApiError('qurbani.animal_outside', 422);
        if (asked.some((a) => a.assignedVolunteerId && a.assignedVolunteerId !== volunteerId))
          throw new ApiError('animal.already_allocated', 409);
        // a held animal keeps the spot its donors may already know; another spot needs a cancel first
        const elsewhere = (a: (typeof asked)[number]) =>
          a.spotDistrictId !== body.spot.districtId ||
          a.spotUpazilaId !== body.spot.upazilaId ||
          a.spotUnionId !== body.spot.unionId;
        if (asked.some((a) => a.assignedVolunteerId === volunteerId && elsewhere(a)))
          throw new ApiError('qurbani.spot_differs', 409);
        const fresh = asked.filter((a) => a.assignedVolunteerId === null);
        const goats = await tx.animal.count({
          where: { projectId, assignedVolunteerId: volunteerId, type: 'goat' },
        });
        if (goats + fresh.filter((a) => a.type === 'goat').length > GOATS_PER_VOLUNTEER)
          throw new ApiError('qurbani.goat_limit', 409);

        if (fresh.length) {
          const now = this.clock.now();
          await tx.animal.updateMany({
            where: { id: { in: fresh.map((a) => a.id) } },
            data: {
              assignedVolunteerId: volunteerId,
              allocatedAt: now,
              allocatedBy: me,
              spotDistrictId: body.spot.districtId,
              spotUpazilaId: body.spot.upazilaId,
              spotUnionId: body.spot.unionId,
              status: 'allocated',
              flowState: 'animal_allocated',
              updatedBy: me,
            },
          });
          for (const a of fresh)
            await this.audit.record(tx, {
              action: 'animal.allocate',
              entityType: 'animal',
              entityId: a.id,
              old: { volunteerUserId: null, flowState: a.flowState },
              new: { volunteerUserId: userId, flowState: 'animal_allocated', spot: body.spot },
            });
          await this.events.animalsGiven(tx, {
            projectId,
            userId,
            count: fresh.length,
            about: createHash('sha256')
              .update(`${now.toISOString()}:${fresh.map((a) => a.id).join(',')}`)
              .digest('hex')
              .slice(0, 16),
            actorId: me,
          });
        }
        // the request itself, also one that gave nothing new
        await this.audit.record(tx, {
          action: 'animal.allocate',
          entityType: 'project',
          entityId: projectId,
          new: { volunteerUserId: userId, asked: ids.length, given: fresh.length },
        });

        const rows = await tx.animal.findMany({
          where: { id: { in: ids } },
          select: ANIMAL_SELECT,
          orderBy: [{ type: 'asc' }, { number: 'asc' }],
        });
        const animals = rows.map(animalViewOf);
        return {
          animals,
          warnings: animals
            .filter((a) => a.type === 'cow' && a.free > 0)
            .map((a) => ({ animalId: a.id, type: a.type, number: a.number, free: a.free })),
        };
      });
    } catch (error) {
      if (isAnimalReassignment(error)) throw new ApiError('animal.already_allocated', 409);
      throw error;
    }
  }

  /** The cancel of an allocation, with its reason, until the animal's photos went to its donors. */
  async deallocate(viewer: ProjectViewer, animalId: string, reason: string): Promise<AnimalView> {
    const me = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM animals WHERE id = ${animalId}::uuid FOR UPDATE`;
      const animal = await tx.animal.findUnique({
        where: { id: animalId },
        select: {
          projectId: true,
          totalShares: true,
          flowState: true,
          spotDistrictId: true,
          spotUpazilaId: true,
          spotUnionId: true,
          assignedVolunteer: { select: { userId: true } },
          animalSharesAnimal: { select: { shares: true } },
        },
      });
      if (!animal) {
        this.access.denied(me, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      await donorSession(tx, this.access, viewer, animal.projectId, 'write');
      if (!animal.assignedVolunteer) throw new ApiError('qurbani.not_allocated', 409);
      await this.reached(tx, viewer, animal.assignedVolunteer.userId);
      const photosSent =
        PHOTOS_GONE.includes(animal.flowState as AnimalFlowState) ||
        (await tx.donorMessage.count({ where: { animalId, kind: 'animal_photos' } })) > 0;
      if (photosSent) throw new ApiError('qurbani.photos_sent', 409);

      // the photos stay as files; they no longer belong to the animal and never reach its donors
      const dropped = await tx.animalPhoto.deleteMany({ where: { animalId } });
      // a message naming the earlier volunteer that is still on its way never leaves, and the
      // donors told of that volunteer wait for a message naming the next one
      const linked = await tx.donorMessage.findMany({
        where: { animalId, kind: 'pre_notification', outboundMessageId: { not: null } },
        select: { outboundMessageId: true },
      });
      await tx.outboundMessage.updateMany({
        where: { id: { in: linked.map((m) => m.outboundMessageId!) }, status: 'queued' },
        data: { status: 'suppressed', nextAttemptAt: null },
      });
      await tx.donorMessage.updateMany({
        where: { animalId, kind: 'pre_notification', status: { not: 'no_address' } },
        data: { status: 'queued', sentAt: null, outboundMessageId: null },
      });
      const taken = animal.animalSharesAnimal.reduce((sum, s) => sum + s.shares, 0);
      await tx.animal.update({
        where: { id: animalId },
        data: {
          assignedVolunteerId: null,
          allocatedAt: null,
          allocatedBy: null,
          spotDistrictId: null,
          spotUpazilaId: null,
          spotUnionId: null,
          status: taken === animal.totalShares ? 'full' : 'empty',
          flowState: 'imported',
          updatedBy: me,
        },
      });
      await this.audit.record(tx, {
        action: 'animal.deallocate',
        entityType: 'animal',
        entityId: animalId,
        old: {
          volunteerUserId: animal.assignedVolunteer.userId,
          flowState: animal.flowState,
          spot: {
            districtId: animal.spotDistrictId,
            upazilaId: animal.spotUpazilaId,
            unionId: animal.spotUnionId,
          },
        },
        new: { volunteerUserId: null, flowState: 'imported', photosDropped: dropped.count },
        reason,
      });
      const row = await tx.animal.findUniqueOrThrow({
        where: { id: animalId },
        select: ANIMAL_SELECT,
      });
      return animalViewOf(row);
    });
  }

  /** The animals of one volunteer of a session, for the office on the volunteer's profile. */
  async ofVolunteer(viewer: ProjectViewer, projectId: string, userId: string) {
    return boundedRead(this.prisma, async (tx) => {
      await donorSession(tx, this.access, viewer, projectId, 'read');
      await this.reached(tx, viewer, userId);
      const rows = await tx.animal.findMany({
        where: { projectId, assignedVolunteer: { userId } },
        select: ANIMAL_SELECT,
        orderBy: [{ type: 'asc' }, { number: 'asc' }],
      });
      return rows.map(animalViewOf);
    });
  }

  /** The caller's own animals on a session they take part in, without a word of the donors. */
  async own(principal: Principal, projectId: string): Promise<OwnAnimalView[]> {
    const assignment = await this.prisma.projectVolunteer.findFirst({
      where: { ...WORKING_ASSIGNMENT, projectId, volunteer: { userId: principal.userId } },
      select: { volunteerId: true },
    });
    if (!assignment) throw new ApiError('permission.not_found', 404);
    const rows = await this.prisma.animal.findMany({
      where: { projectId, assignedVolunteerId: assignment.volunteerId },
      select: ANIMAL_SELECT,
      orderBy: [{ type: 'asc' }, { number: 'asc' }],
    });
    return rows.map((row) => {
      const a = animalViewOf(row);
      const photos = PHOTO_KINDS.filter((k) => a.photos.some((p) => p.kind === k));
      return {
        id: a.id,
        type: a.type,
        number: a.number,
        totalShares: a.totalShares,
        taken: a.taken,
        state: a.state,
        spot: a.spot,
        photos,
        missingPhotos: PHOTO_KINDS.filter((k) => !photos.includes(k)),
      };
    });
  }

  /** The volunteer's profile inside the caller's reach; 404 (logged) outside it. */
  private async reached(tx: Tx, viewer: ProjectViewer, userId: string) {
    const volunteer = await tx.volunteer.findFirst({
      where: { AND: [{ userId }, volunteerWhere(viewer.scope)] },
      select: { id: true },
    });
    if (!volunteer) {
      this.access.denied(viewer.principal.userId, viewer.scope.permission, viewer.scope.entity);
      throw new ApiError('permission.not_found', 404);
    }
    return volunteer.id;
  }

  /**
   * The volunteer an allocation goes to: inside the caller's reach (404 outside it), taking part in
   * the session and not blocked (422 otherwise). Their assignment stays locked until the request
   * ends, so two requests for the same volunteer count the goats one after the other.
   */
  private async taker(tx: Tx, viewer: ProjectViewer, projectId: string, userId: string) {
    const volunteerId = await this.reached(tx, viewer, userId);
    await tx.$queryRaw`SELECT pv.id FROM project_volunteers pv
       WHERE pv.project_id = ${projectId}::uuid AND pv.volunteer_id = ${volunteerId}::uuid
         AND pv.ended_at IS NULL
       ORDER BY pv.id FOR UPDATE`;
    const working = await tx.projectVolunteer.findFirst({
      where: workingIn(projectId, undefined, userId),
      select: { id: true },
    });
    if (!working || (await blockedAmong(tx, [volunteerId])).size)
      throw new ApiError('qurbani.volunteer_unfit', 422);
    return volunteerId;
  }
}

/** A spot whose union lies in its upazila and its upazila in its district; 422 otherwise. */
async function checkSpot(tx: Tx, spot: AnimalAllocation['spot']) {
  const places = await tx.location.findMany({
    where: { id: { in: [spot.districtId, spot.upazilaId, spot.unionId] }, active: true },
    select: { id: true, level: true, parentId: true },
  });
  const at = new Map(places.map((p) => [p.id, p]));
  const district = at.get(spot.districtId);
  const upazila = at.get(spot.upazilaId);
  const union = at.get(spot.unionId);
  const holds =
    district?.level === 'district' &&
    upazila?.level === 'upazila' &&
    upazila.parentId === district.id &&
    union?.level === 'union' &&
    union.parentId === upazila.id;
  if (!holds) throw new ApiError('qurbani.spot_invalid', 422);
}
