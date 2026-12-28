import { uuidv7 } from '@css/shared';
import {
  ANIMAL_PHOTO_KINDS,
  type AnimalFlowState,
  type AnimalPhotoKind,
  PHOTOS_GONE,
} from '@css/shared/qurbani';
import { volunteerWhere } from '../../access/scope.js';
import type { AccessService } from '../../access/service.js';
import type { AuditWriter } from '../../audit/audit-writer.js';
import type { Principal } from '../../auth/principal.js';
import type { PrismaService, Tx } from '../../core/prisma.service.js';
import { ApiError } from '../../i18n/api-error.js';
import type { ProjectViewer } from '../projects.js';
import { donorSession } from './session.js';

/** The kind of file an animal's photo is uploaded as. */
export const ANIMAL_PHOTO = 'animal_photo';
export const ANIMAL_ENTITY = 'animal';
/** The permission an animal's photo is added through, by its volunteer and by the region's officials. */
export const ANIMAL_PHOTO_PERMISSION = 'animal.photo.upload';

const isPhotoKind = (slot: string): slot is AnimalPhotoKind =>
  (ANIMAL_PHOTO_KINDS as readonly string[]).includes(slot);

/** What an upload of an animal's photo declares. */
interface PhotoUpload {
  kind: string;
  entityType: string;
  entityId: string;
  slot: string;
  source: string;
}

/** One of an animal's photos, as the office checks it before the photo email. */
export interface AnimalPhotoView {
  kind: AnimalPhotoKind;
  fileId: string;
  mime: string;
  source: string;
  capturedAt: string | null;
  uploadedAt: string;
  uploadedByName: string | null;
  virusScan: string;
  flags: string[];
}

/** An animal's photos, the kinds still missing, and whether they went to the donors. */
export interface AnimalPhotosView {
  animalId: string;
  photos: AnimalPhotoView[];
  missing: AnimalPhotoKind[];
  sent: boolean;
}

/**
 * Whether an animal's photo may be added now: an animal given to a volunteer whose photos have not
 * gone to the donors, under one of its three slots; its volunteer adds it from the camera alone.
 * Read when the upload starts, and again under the animal's lock when the file arrives, since the
 * photo email may have been pressed or the allocation cancelled while the bytes came.
 */
export async function assertAnimalPhotoOpen(
  db: Tx,
  principal: Principal,
  upload: PhotoUpload,
): Promise<void> {
  if (upload.entityType !== ANIMAL_ENTITY) return;
  if (upload.kind !== ANIMAL_PHOTO || !isPhotoKind(upload.slot))
    throw new ApiError('file.kind_not_allowed', 422);
  const animal = await db.animal.findUnique({
    where: { id: upload.entityId },
    select: {
      flowState: true,
      assignedVolunteer: { select: { userId: true } },
      donorMessagesAnimal: { where: { kind: 'animal_photos' }, select: { id: true }, take: 1 },
    },
  });
  if (!animal) throw new ApiError('permission.not_found', 404);
  if (!animal.assignedVolunteer) throw new ApiError('qurbani.not_allocated', 409);
  if (
    PHOTOS_GONE.includes(animal.flowState as AnimalFlowState) ||
    animal.donorMessagesAnimal.length > 0
  )
    throw new ApiError('qurbani.photos_sent', 409);
  // a volunteer adds the photos of their own animal, and only from the camera; the region's
  // officials may also replace one from a file
  if (principal.kind !== 'staff') {
    if (animal.assignedVolunteer.userId !== principal.userId)
      throw new ApiError('permission.not_found', 404);
    if (upload.source !== 'camera') throw new ApiError('file.source_not_allowed', 422);
  }
}

/**
 * The three photos of a Qurbani animal (animal, meat, packet): added by its volunteer from the
 * in-app camera, or replaced by an official of the region from a file, until the photo email is
 * pressed; each kind holds one photo, a new one replacing the earlier, whose file is kept.
 */
export class AnimalPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * A finalized upload of an animal's photo becomes the photo of its kind, under the animal's lock
   * and after the checks of the start are read again; audited with the file it replaced.
   */
  async photoArrived(
    tx: Tx,
    principal: Principal,
    upload: PhotoUpload & { fileId: string },
  ): Promise<void> {
    if (upload.kind !== ANIMAL_PHOTO || upload.entityType !== ANIMAL_ENTITY) return;
    await tx.$queryRaw`SELECT id FROM animals WHERE id = ${upload.entityId}::uuid FOR UPDATE`;
    await assertAnimalPhotoOpen(tx, principal, upload);
    const kind = upload.slot as AnimalPhotoKind;
    const earlier = await tx.animalPhoto.findUnique({
      where: { animalId_kind: { animalId: upload.entityId, kind } },
      select: { fileId: true },
    });
    await tx.animalPhoto.upsert({
      where: { animalId_kind: { animalId: upload.entityId, kind } },
      create: {
        id: uuidv7(),
        animalId: upload.entityId,
        kind,
        fileId: upload.fileId,
        createdBy: principal.userId,
        updatedBy: principal.userId,
      },
      update: { fileId: upload.fileId, updatedAt: new Date(), updatedBy: principal.userId },
    });
    await this.audit.record(tx, {
      action: earlier ? 'animal.photo.replace' : 'animal.photo.add',
      entityType: 'animal',
      entityId: upload.entityId,
      old: earlier ? { kind, fileId: earlier.fileId } : undefined,
      new: { kind, fileId: upload.fileId, source: upload.source },
    });
  }

  /** An animal's photos for the office, inside the session and the reach of its volunteer. */
  async list(viewer: ProjectViewer, animalId: string): Promise<AnimalPhotosView> {
    const me = viewer.principal.userId;
    return this.prisma.$transaction(async (tx) => {
      const animal = await tx.animal.findUnique({
        where: { id: animalId },
        select: {
          projectId: true,
          flowState: true,
          assignedVolunteer: { select: { userId: true } },
          animalPhotosAnimal: {
            select: {
              kind: true,
              file: {
                select: {
                  id: true,
                  mime: true,
                  source: true,
                  capturedAt: true,
                  uploadedAt: true,
                  virusScan: true,
                  flags: true,
                  uploadedByRef: { select: { displayName: true } },
                },
              },
            },
          },
        },
      });
      if (!animal) {
        this.access.denied(me, viewer.scope.permission, viewer.scope.entity);
        throw new ApiError('permission.not_found', 404);
      }
      await donorSession(tx, this.access, viewer, animal.projectId, 'read');
      const holder = animal.assignedVolunteer?.userId;
      if (holder) {
        const reached = await tx.volunteer.count({
          where: { AND: [{ userId: holder }, volunteerWhere(viewer.scope)] },
        });
        if (!reached) {
          this.access.denied(me, viewer.scope.permission, viewer.scope.entity);
          throw new ApiError('permission.not_found', 404);
        }
      }
      const byKind = new Map(animal.animalPhotosAnimal.map((p) => [p.kind, p.file]));
      const photos: AnimalPhotoView[] = [];
      for (const kind of ANIMAL_PHOTO_KINDS) {
        const file = byKind.get(kind);
        if (!file) continue;
        photos.push({
          kind,
          fileId: file.id,
          mime: file.mime,
          source: file.source,
          capturedAt: file.capturedAt?.toISOString() ?? null,
          uploadedAt: file.uploadedAt.toISOString(),
          uploadedByName: file.uploadedByRef?.displayName ?? null,
          virusScan: file.virusScan,
          flags: file.flags,
        });
      }
      return {
        animalId,
        photos,
        missing: ANIMAL_PHOTO_KINDS.filter((k) => !byKind.has(k)),
        sent: PHOTOS_GONE.includes(animal.flowState as AnimalFlowState),
      };
    });
  }
}
