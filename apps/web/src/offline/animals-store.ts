import type { AnimalOnPhone, AnimalSet } from '../api/schemas/sync';
import { offlineDb, type PhotoRow } from './db';
import * as photoQueue from './photo-queue';
import { cachedAnimalSets, META, metaString } from './snapshot';
import { syncEngine } from './sync-engine';

/**
 * The Qurbani animals of a volunteer on the phone (docs/architecture/OFFLINE_SYNC.md, animal
 * photos): the animal is known to the server already, so each photo waits in the photo queue
 * under the animal's own id and goes up straight when the network returns, with no record before
 * it.
 */

/** The three photos of an animal, in the order they are taken. */
export const ANIMAL_SLOTS = ['animal', 'meat', 'packet'] as const;
export type AnimalSlotKind = (typeof ANIMAL_SLOTS)[number];

/** Where one photo of an animal stands, as the phone sees it. */
export interface AnimalSlot {
  kind: AnimalSlotKind;
  /** Not taken; on the phone, waiting for the network; with the server; refused by the server. */
  state: 'missing' | 'waiting' | 'sent' | 'refused';
  /** The queued photo, for its preview; null when the phone holds none. */
  photoId: string | null;
  failureCode: string | null;
}

/** The animals of one session the last pull gave the person, or null when it gave none. */
export async function animalSetOf(projectId: string): Promise<AnimalSet | null> {
  return (await cachedAnimalSets()).find((s) => s.projectId === projectId) ?? null;
}

/** Where each photo of the given animals stands, by the animal's id. */
export async function slotsOf(
  animals: readonly AnimalOnPhone[],
): Promise<Map<string, AnimalSlot[]>> {
  const ids = new Set(animals.map((a) => a.animalId));
  const rows = await offlineDb()
    .photos.filter((r) => ids.has(r.clientUuid))
    .toArray();
  const pulled = await metaString(META.pulledAt);
  const pulledAt = pulled ? new Date(pulled) : null;
  return new Map(animals.map((a) => [a.animalId, slotsFor(a, rows, pulledAt)]));
}

/**
 * The newest photo the phone holds for each slot decides it; else what the server holds. A photo
 * that went up before the last pull and that the pull no longer names was dropped on the server
 * (its allocation cancelled): the slot is to take again.
 */
function slotsFor(
  animal: AnimalOnPhone,
  rows: readonly PhotoRow[],
  pulledAt: Date | null,
): AnimalSlot[] {
  return ANIMAL_SLOTS.map((kind) => {
    const newest = rows
      .filter((r) => r.clientUuid === animal.animalId && r.slot === kind)
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())[0];
    const dropped =
      newest?.state === 'uploaded' &&
      !animal.photos.includes(kind) &&
      pulledAt !== null &&
      (newest.uploadedAt ?? newest.createdAt).getTime() < pulledAt.getTime();
    if (newest && !dropped) {
      const state =
        newest.state === 'uploaded' ? 'sent' : photoQueue.isRefused(newest) ? 'refused' : 'waiting';
      return { kind, state, photoId: newest.id, failureCode: newest.failureCode };
    }
    const sent = animal.photos.includes(kind);
    return { kind, state: sent ? 'sent' : 'missing', photoId: null, failureCode: null };
  });
}

/**
 * Keeps a photo of an animal for its slot and starts a flush. A photo of the same slot taken
 * before and not yet on its way goes, so only the newest is sent.
 */
export async function queueAnimalPhoto(input: {
  animalId: string;
  slot: AnimalSlotKind;
  photo: photoQueue.TakenPhoto;
}): Promise<string> {
  const id = await photoQueue.add({
    clientUuid: input.animalId,
    slot: input.slot,
    blob: input.photo.blob,
    facts: input.photo.facts,
    place: photoQueue.ANIMAL_PHOTO_PLACE,
  });
  const older = await offlineDb()
    .photos.filter(
      (r) =>
        r.clientUuid === input.animalId &&
        r.slot === input.slot &&
        r.id !== id &&
        r.state !== 'uploading',
    )
    .toArray();
  for (const row of older) await photoQueue.drop(row.id);
  void syncEngine.flush('write').catch(() => undefined);
  return id;
}
