import { ANIMAL_PHOTO_KINDS, type AnimalType, photosGone } from '@css/shared/qurbani';
import { z } from 'zod';
import type { EffectiveAccess } from '../access/effective.js';
import { holdsPermission } from '../access/scope.js';
import type { Principal } from '../auth/principal.js';
import type { PrismaService } from '../core/prisma.service.js';
import { ANIMAL_PHOTO_PERMISSION } from '../services/qurbani/animal-photos.js';

const place = z.object({ id: z.uuid(), nameBn: z.string(), nameEn: z.string() });
const photoKind = z.enum(ANIMAL_PHOTO_KINDS);

/**
 * One animal the volunteer holds, named by what its photos need: its number, its shares, the spot
 * of its Qurbani and the photos the server holds. Nothing of its donors travels.
 */
const animalOnPhone = z.object({
  animalId: z.uuid(),
  type: z.enum(['cow', 'goat']),
  number: z.int(),
  totalShares: z.int(),
  taken: z.int(),
  spot: z
    .object({ district: place.nullable(), upazila: place.nullable(), union: place.nullable() })
    .nullable(),
  photos: z.array(photoKind),
  missingPhotos: z.array(photoKind),
  /** The photos went to the donors: none is taken or replaced any more. */
  photosSent: z.boolean(),
});

/** The animals one volunteer holds on one Qurbani session. */
export const animalSetView = z.object({
  projectId: z.uuid(),
  animals: z.array(animalOnPhone),
});
export type SnapshotAnimals = z.infer<typeof animalSetView>;

const PLACE = { select: { id: true, nameBn: true, nameEn: true } } as const;

/**
 * The animals given to the volunteer on each project they work on, so the three photos of each
 * are taken at the Qurbani without network. An animal given to someone else, or whose allocation
 * was cancelled, leaves the set with the next pull.
 */
export async function animalSets(
  { prisma }: { prisma: PrismaService },
  principal: Principal,
  effective: EffectiveAccess,
  projectIds: readonly string[],
): Promise<SnapshotAnimals[]> {
  if (!projectIds.length || !holdsPermission(ANIMAL_PHOTO_PERMISSION, effective.grants)) return [];
  const rows = await prisma.animal.findMany({
    where: {
      projectId: { in: [...projectIds] },
      assignedVolunteer: { userId: principal.userId },
    },
    orderBy: [{ projectId: 'asc' }, { type: 'asc' }, { number: 'asc' }],
    select: {
      id: true,
      projectId: true,
      type: true,
      number: true,
      totalShares: true,
      flowState: true,
      spotDistrict: PLACE,
      spotUpazila: PLACE,
      spotUnion: PLACE,
      animalSharesAnimal: { select: { shares: true } },
      animalPhotosAnimal: { select: { kind: true } },
      donorMessagesAnimal: { where: { kind: 'animal_photos' }, select: { id: true }, take: 1 },
    },
  });
  const byProject = new Map<string, SnapshotAnimals['animals']>();
  for (const row of rows) {
    const held = new Set(row.animalPhotosAnimal.map((p) => p.kind));
    const placed = row.spotDistrict ?? row.spotUpazila ?? row.spotUnion;
    const list = byProject.get(row.projectId) ?? [];
    list.push({
      animalId: row.id,
      type: row.type as AnimalType,
      number: row.number,
      totalShares: row.totalShares,
      taken: row.animalSharesAnimal.reduce((sum, s) => sum + s.shares, 0),
      spot: placed
        ? { district: row.spotDistrict, upazila: row.spotUpazila, union: row.spotUnion }
        : null,
      photos: ANIMAL_PHOTO_KINDS.filter((k) => held.has(k)),
      missingPhotos: ANIMAL_PHOTO_KINDS.filter((k) => !held.has(k)),
      photosSent: photosGone(row.flowState) || row.donorMessagesAnimal.length > 0,
    });
    byProject.set(row.projectId, list);
  }
  return [...byProject].map(([projectId, animals]) => ({ projectId, animals }));
}
