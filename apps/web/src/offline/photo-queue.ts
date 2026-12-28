import { uuidv7 } from '@css/shared';
import type { FileKind, FileSource } from '@css/shared/files';
import type { Answer } from '@css/shared/forms';
import { ISSUE_ENTITY, ISSUE_PHOTO } from '@css/shared/issues';
import {
  isTransientStatus,
  nextRetryAt,
  pendingPhotoAnswer,
  PHOTO_BUDGET_BYTES,
  PHOTO_WARN_RATIO,
  RETRY_EXHAUSTED,
  retryExhausted,
} from '@css/shared/sync';
import { ApiFailure, deviceInfo } from '../api/client';
import { uploadFile, type UploadOptions, type UploadTarget } from '../lib/uploads';
import { open, seal } from './crypto';
import { offlineDb, type PhotoRow } from './db';
import { requireDataKey } from './keys';
import { type NewRecord, newRow } from './outbox';

/**
 * The photo queue (docs/architecture/OFFLINE_SYNC.md, photo queue and resumable upload): a photo
 * taken for a record the server does not know yet waits here, its bytes and its capture facts
 * sealed in one block, and goes up through the chunked upload once the record has its server
 * id. The queue has a budget by platform; at four fifths the screens warn, at the top a new photo
 * is refused until space is freed. An uploaded photo stays, so its preview works without network,
 * until the person frees space or the record leaves the phone.
 */

/** What a photo carries beside its bytes. */
export interface PhotoFacts {
  name: string;
  mime: string;
  source: FileSource;
  capturedAt?: string;
  gps?: { lat: number; lng: number };
}

/** A photo just taken or chosen, with what the phone knows of it. */
export interface TakenPhoto {
  blob: Blob;
  facts: PhotoFacts;
}

export interface QueueUsage {
  usedBytes: number;
  budgetBytes: number;
  level: 'ok' | 'warn' | 'full';
}

/** The message key of a photo refused because the queue is full. */
export const PHOTO_BUDGET_FULL = 'offline.photo_budget_full';

const WAITING_STATES = ['pending', 'uploading', 'failed'] as const;

/**
 * Changes a photo row by reading and writing it whole, as the outbox does: an in-place update
 * would clone the sealed bytes again on their way back, and a clone across realms (the test
 * runner's browser) loses their type.
 */
async function patch(id: string, change: Partial<PhotoRow>): Promise<void> {
  const db = offlineDb();
  const row = await db.photos.get(id);
  if (row) await db.photos.put({ ...row, ...change });
}

/** What a queued photo is and the kind of record it goes to. */
export interface PhotoPlace {
  kind: FileKind;
  entityType: 'application' | 'activity' | 'voucher' | 'issue' | 'animal';
  /** The day's group photo, which goes to the day's activity the server names with its row. */
  onGroup?: boolean;
}

/** An application's form photo, the place of every photo unless a record says otherwise. */
export const FORM_PHOTO: PhotoPlace = { kind: 'form_photo', entityType: 'application' };
/** The proof photo of a distribution row, uploaded to the row's activity. */
export const DISTRIBUTION_PHOTO: PhotoPlace = {
  kind: 'distribution_proof',
  entityType: 'activity',
};
/** The day's group photo of a gathered distribution, uploaded to the day's group activity. */
export const GROUP_PHOTO: PhotoPlace = { ...DISTRIBUTION_PHOTO, onGroup: true };
/** The placard photo of a self-reliance purchase, uploaded to the purchase's activity. */
export const PLACARD_PHOTO: PhotoPlace = { kind: 'placard_photo', entityType: 'activity' };
/** A photo of a house's update, uploaded to the update's activity. */
export const CONSTRUCTION_PHOTO: PhotoPlace = {
  kind: 'construction_proof',
  entityType: 'activity',
};
/** A photo of a problem, uploaded to its issue. */
export const ISSUE_PHOTO_PLACE: PhotoPlace = { kind: ISSUE_PHOTO, entityType: ISSUE_ENTITY };
/** A photo of a field visit, uploaded to the visit's activity. */
export const VISIT_PHOTO_PLACE: PhotoPlace = { kind: 'visit_photo', entityType: 'activity' };
/** A photo of a Qurbani animal, uploaded straight to the animal the server already knows. */
export const ANIMAL_PHOTO_PLACE: PhotoPlace = { kind: 'animal_photo', entityType: 'animal' };
/** The photo of a voucher of a purchase, uploaded to the voucher. */
export const VOUCHER_PHOTO: PhotoPlace = { kind: 'voucher', entityType: 'voucher' };

/** Where a photo goes and what the phone knows of it. */
export function photoTarget(
  entityId: string,
  slot: string,
  facts: Pick<PhotoFacts, 'source' | 'capturedAt' | 'gps'>,
  recordCreatedAt?: Date,
  place: PhotoPlace = FORM_PHOTO,
): UploadTarget {
  return {
    kind: place.kind,
    entityType: place.entityType,
    entityId,
    slot,
    source: facts.source,
    ...(recordCreatedAt ? { recordCreatedAt: recordCreatedAt.toISOString() } : {}),
    ...(facts.capturedAt ? { capturedAt: facts.capturedAt } : {}),
    ...(facts.gps ? { gps: facts.gps } : {}),
  };
}

/** The budget of this phone: iPhones hold less (the system may clear site data sooner). */
export function budgetBytes(): number {
  return deviceInfo().platform === 'ios' ? PHOTO_BUDGET_BYTES.ios : PHOTO_BUDGET_BYTES.android;
}

/** The facts and the bytes in one block: a length-prefixed JSON head, then the photo. */
function pack(facts: PhotoFacts, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = new TextEncoder().encode(JSON.stringify(facts));
  const out = new Uint8Array(4 + head.length + bytes.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(bytes, 4 + head.length);
  return out;
}

function unpack(block: Uint8Array<ArrayBuffer>): { facts: PhotoFacts; bytes: Uint8Array } {
  const headLength = new DataView(block.buffer, block.byteOffset).getUint32(0);
  const facts = JSON.parse(
    new TextDecoder().decode(block.subarray(4, 4 + headLength)),
  ) as PhotoFacts;
  return { facts, bytes: block.subarray(4 + headLength) };
}

/** What the queue holds against its budget; `budget` is for the tests. */
export async function usage(budget = budgetBytes()): Promise<QueueUsage> {
  const usedBytes = await usedOf(offlineDb());
  const level =
    usedBytes >= budget ? 'full' : usedBytes >= budget * PHOTO_WARN_RATIO ? 'warn' : 'ok';
  return { usedBytes, budgetBytes: budget, level };
}

/** A photo to keep for a record's slot. */
export interface NewPhoto extends TakenPhoto {
  clientUuid: string;
  slot: string;
  /** What the photo is and where it goes; an application's form photo when absent. */
  place?: PhotoPlace;
}

/** The photo sealed with its facts, ready to be written. */
async function sealPhoto(input: NewPhoto): Promise<PhotoRow> {
  const key = requireDataKey();
  const bytes = new Uint8Array(await input.blob.arrayBuffer());
  const sealed = await seal(key, pack(input.facts, bytes));
  return {
    id: uuidv7(),
    clientUuid: input.clientUuid,
    slot: input.slot,
    ...(input.place ?? FORM_PHOTO),
    state: 'pending',
    size: input.blob.size,
    attempts: 0,
    nextRetryAt: null,
    failureCode: null,
    fileId: null,
    createdAt: new Date(),
    iv: sealed.iv,
    data: sealed.data,
  };
}

/** Writes sealed photos inside the caller's transaction, all of them or none. */
async function putAll(rows: readonly PhotoRow[], budget: number): Promise<void> {
  const db = offlineDb();
  const size = rows.reduce((sum, r) => sum + r.size, 0);
  if (size && (await usedOf(db)) + size > budget) throw new Error(PHOTO_BUDGET_FULL);
  await db.photos.bulkPut([...rows]);
  await db.photoSizes.bulkPut(
    rows.map((r) => ({ id: r.id, clientUuid: r.clientUuid, size: r.size })),
  );
}

/** Adds a photo for a record's slot; refused when the queue would pass its budget. */
export async function add(input: NewPhoto & { budget?: number }): Promise<string> {
  const row = await sealPhoto(input);
  const db = offlineDb();
  // the check and the write in one transaction, so two photos chosen together cannot both slip in
  await db.transaction('rw', [db.photos, db.photoSizes], () =>
    putAll([row], input.budget ?? budgetBytes()),
  );
  return row.id;
}

/**
 * Writes a new record and its photos together: a send that starts meanwhile meets the record with
 * every photo it announces, and one that cannot be kept leaves nothing behind.
 */
export async function keepWithPhotos(
  record: NewRecord & { clientUuid: string },
  photos: readonly Omit<NewPhoto, 'clientUuid'>[],
): Promise<void> {
  const size = photos.reduce((sum, p) => sum + p.blob.size, 0);
  // before any photo is read and sealed, which takes time on a slow phone
  if (size && !(await hasRoomFor(size))) throw new Error(PHOTO_BUDGET_FULL);
  const row = await newRow({ ...record, now: record.now ?? new Date() });
  const sealed: PhotoRow[] = [];
  for (const photo of photos)
    sealed.push(await sealPhoto({ ...photo, clientUuid: record.clientUuid }));
  const db = offlineDb();
  await db.transaction('rw', [db.outbox, db.photos, db.photoSizes], async () => {
    await putAll(sealed, budgetBytes());
    await db.outbox.put(row);
  });
}

/**
 * Takes a refused photo again: the new one joins the queue for the same record first, and only then
 * does the refused one go, so the record is never left with neither. False, with nothing kept, when
 * the photo is gone or no longer refused (sent again meanwhile).
 */
export async function replaceRefused(
  photoId: string,
  photo: { blob: Blob; facts: PhotoFacts },
  place: PhotoPlace,
): Promise<boolean> {
  const old = await offlineDb().photos.get(photoId);
  if (!old || !isRefused(old)) return false;
  await add({ clientUuid: old.clientUuid, slot: old.slot, ...photo, place });
  await drop(old.id);
  return true;
}

/** Whether a photo of this size still fits in the queue's budget on this phone. */
export async function hasRoomFor(size: number, budget = budgetBytes()): Promise<boolean> {
  return (await usedOf(offlineDb())) + size <= budget;
}

/** The bytes the queue holds, added up from the size table alone, never from the photos. */
async function usedOf(db: ReturnType<typeof offlineDb>): Promise<number> {
  return (await db.photoSizes.toArray()).reduce((sum, r) => sum + r.size, 0);
}

/** The photo's bytes and facts, opened with the data key. */
export async function read(id: string): Promise<{ blob: Blob; facts: PhotoFacts } | null> {
  const row = await offlineDb().photos.get(id);
  if (!row || row.data.byteLength === 0) return null;
  const { facts, bytes } = unpack(await open(requireDataKey(), { iv: row.iv, data: row.data }));
  return { blob: new Blob([new Uint8Array(bytes)], { type: facts.mime }), facts };
}

/** The ids of the photos not yet uploaded, as the answers may name them. */
export async function waitingIds(): Promise<Set<string>> {
  const rows = await offlineDb()
    .photos.where('state')
    .anyOf([...WAITING_STATES])
    .toArray();
  return new Set(rows.map((r) => r.id));
}

/** How many photos are not uploaded yet: what a logout would lose with them. */
export function waitingPhotoCount(): Promise<number> {
  return offlineDb()
    .photos.where('state')
    .anyOf([...WAITING_STATES])
    .count();
}

/** How many photos still wait for each record. */
export async function waitingByRecord(): Promise<Map<string, number>> {
  const rows = await offlineDb()
    .photos.where('state')
    .anyOf([...WAITING_STATES])
    .toArray();
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.clientUuid, (map.get(row.clientUuid) ?? 0) + 1);
  return map;
}

/**
 * The answers with every photo still on the phone marked as pending in its slot, so the server
 * keeps the slot open for the upload instead of a file id it cannot know.
 */
export async function markPending(answers: Answer[]): Promise<Answer[]> {
  const rows = await offlineDb().photos.toArray();
  if (!rows.length) return answers;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return answers.map((a) => {
    const value = a.value as { t?: string; v?: unknown };
    const ids = Array.isArray(value?.v) ? (value.v as unknown[]) : [];
    if (!['photo', 'file', 'signature'].includes(value?.t ?? '')) return a;
    const queued = ids.filter((id): id is string => typeof id === 'string' && byId.has(id));
    if (!queued.length) return a;
    // a photo still on its way keeps the slot open; one the server holds is named by its file
    if (queued.some((id) => byId.get(id)!.state !== 'uploaded' || !byId.get(id)!.fileId))
      return pendingPhotoAnswer(a.fieldKey, a.repeatIndex ?? 0) as unknown as Answer;
    const named = ids.map((id) =>
      typeof id === 'string' && byId.has(id) ? byId.get(id)!.fileId! : id,
    );
    return { ...a, value: { ...value, v: named } } as Answer;
  });
}

/** Once a record's last photo went up, the record no longer waits for photos (its badge goes). */
async function settleRecord(clientUuid: string): Promise<void> {
  const db = offlineDb();
  const waiting = await db.photos
    .where('clientUuid')
    .equals(clientUuid)
    .filter((p) => p.state !== 'uploaded')
    .count();
  if (waiting) return;
  const record = await db.outbox.get(clientUuid);
  const serverId = record?.serverId ?? clientUuid;
  // the record's own row and the rows aimed at the same application (its send, its edits);
  // each written whole, as every sealed row is
  const related = (await db.outbox.toArray()).filter(
    (r) =>
      r.photosPending &&
      (r.clientUuid === clientUuid ||
        r.serverId === serverId ||
        r.target === serverId ||
        r.target === clientUuid),
  );
  for (const r of related) await db.outbox.put({ ...r, photosPending: false });
}

/** Photos left on their way by a closed app wait again; the upload resumes under the same id. */
export async function recoverInterrupted(): Promise<void> {
  const db = offlineDb();
  const stuck = await db.photos.where('state').equals('uploading').toArray();
  for (const row of stuck) await patch(row.id, { state: 'pending' });
}

/** The queued photos ready to go now, oldest first. */
export async function due(now: Date): Promise<PhotoRow[]> {
  return (await offlineDb().photos.where('state').anyOf(['pending', 'failed']).toArray())
    .filter((r) => r.state === 'pending' || r.failureCode === null)
    .filter((r) => r.nextRetryAt === null || r.nextRetryAt.getTime() <= now.getTime())
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * The server's id of the record a photo goes to, or null while the server does not know it: the
 * record itself, or for a group photo the day's activity the server named with the record (the
 * record itself when it named none, so the photo never waits for nothing).
 */
async function serverIdFor(
  photo: Pick<PhotoRow, 'clientUuid' | 'onGroup'>,
): Promise<string | null> {
  const record = await offlineDb().outbox.get(photo.clientUuid);
  // a photo keyed by a server id straight away has no record row of its own
  if (!record) return photo.clientUuid;
  if (!record.serverId) return null;
  return photo.onGroup ? (record.groupActivityId ?? record.serverId) : record.serverId;
}

/**
 * The earliest time a photo that can go wants to try again, or null: a photo whose record the
 * server does not know yet waits for the record, not for a timer.
 */
export async function nextDue(): Promise<Date | null> {
  const rows = await offlineDb().photos.where('state').equals('pending').toArray();
  const ready: PhotoRow[] = [];
  for (const row of rows) if (await serverIdFor(row)) ready.push(row);
  if (ready.some((r) => r.nextRetryAt === null)) return new Date(0);
  const times = ready.map((r) => r.nextRetryAt!.getTime());
  return times.length ? new Date(Math.min(...times)) : null;
}

/**
 * Uploads the photos whose records the server knows, one after another: each through the
 * chunked upload under the photo's own id, so a dropped connection resumes the same session. A
 * transient failure climbs the retry ladder; a refusal fails the photo for good with its code.
 */
export async function uploadDue(
  now: () => Date,
  options: { sleep?: UploadOptions['sleep']; random?: () => number } = {},
): Promise<number> {
  const db = offlineDb();
  let uploaded = 0;
  for (const row of await due(now())) {
    // a photo of an animal's slot taken again later is not sent: only the newest may stand there
    if (await superseded(row)) {
      await drop(row.id);
      continue;
    }
    const record = await db.outbox.get(row.clientUuid);
    const serverId = await serverIdFor(row);
    if (!serverId) continue;
    const photo = await read(row.id);
    if (!photo) continue;
    await patch(row.id, { state: 'uploading', attempts: row.attempts + 1 });
    try {
      const stored = await uploadFile(
        photo.blob,
        photoTarget(serverId, row.slot, photo.facts, record?.createdAt, {
          kind: row.kind ?? FORM_PHOTO.kind,
          entityType: row.entityType ?? FORM_PHOTO.entityType,
        }),
        { clientUuid: row.id, ...(options.sleep ? { sleep: options.sleep } : {}) },
      );
      await patch(row.id, {
        state: 'uploaded',
        nextRetryAt: null,
        failureCode: null,
        fileId: stored.id,
        uploadedAt: now(),
      });
      await settleRecord(row.clientUuid);
      uploaded += 1;
    } catch (error) {
      const at = now();
      if (error instanceof ApiFailure && [401, 403, 426].includes(error.status)) {
        // the session, the person's right or the app's age: the engine says what to do; the photo waits
        await patch(row.id, { state: 'pending' });
        throw error;
      }
      const transient = !(error instanceof ApiFailure) || isTransientStatus(error.status);
      if (!transient) {
        await patch(row.id, {
          state: 'failed',
          failureCode: error instanceof ApiFailure ? error.code : 'failed',
          nextRetryAt: null,
        });
        continue;
      }
      if (retryExhausted(row.createdAt, at)) {
        await patch(row.id, {
          state: 'failed',
          failureCode: RETRY_EXHAUSTED,
          nextRetryAt: null,
        });
        continue;
      }
      await patch(row.id, {
        state: 'pending',
        nextRetryAt: nextRetryAt(
          row.attempts + 1,
          at,
          error instanceof ApiFailure ? error.retryAfter : undefined,
          options.random,
        ),
      });
    }
  }
  return uploaded;
}

/**
 * Whether a photo of an animal has a newer photo for the same slot on the phone. The server keeps
 * one photo per slot, the last one stored, so an older photo sent after the newer would replace it.
 */
async function superseded(row: PhotoRow): Promise<boolean> {
  if (row.entityType !== 'animal') return false;
  const newer = await offlineDb()
    .photos.where('clientUuid')
    .equals(row.clientUuid)
    .filter((r) => r.slot === row.slot && r.createdAt.getTime() > row.createdAt.getTime())
    .count();
  return newer > 0;
}

/** Drops the photos the server holds already; the waiting ones never go by themselves. */
export async function freeSpace(): Promise<number> {
  const db = offlineDb();
  const rows = await db.photos.where('state').equals('uploaded').toArray();
  const ids = rows.map((r) => r.id);
  await db.transaction('rw', [db.photos, db.photoSizes], async () => {
    await db.photos.bulkDelete(ids);
    await db.photoSizes.bulkDelete(ids);
  });
  return rows.reduce((sum, r) => sum + r.size, 0);
}

/** A photo the server refused for good, not one that only ran out of tries on a bad network. */
export const isRefused = (row: Pick<PhotoRow, 'state' | 'failureCode'>): boolean =>
  row.state === 'failed' && row.failureCode !== RETRY_EXHAUSTED;

/** A refused photo as the sync centre names it. */
export interface RefusedPhoto {
  id: string;
  clientUuid: string;
  slot: string;
  failureCode: string | null;
  createdAt: Date;
}

/** The refused ones among photo rows already read, oldest first. */
export const refusedOf = (rows: readonly PhotoRow[]): RefusedPhoto[] =>
  rows
    .filter(isRefused)
    .map(({ id, clientUuid, slot, failureCode, createdAt }) => ({
      id,
      clientUuid,
      slot,
      failureCode,
      createdAt,
    }))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

/** The photos the server refused: they never go by themselves, so the person acts on each. */
export async function refused(): Promise<RefusedPhoto[]> {
  return refusedOf(await offlineDb().photos.where('state').equals('failed').toArray());
}

/** The photos of one record still on the phone. */
export interface PhotosLeft {
  /** How many have yet to go up by themselves. */
  photosWaiting: number;
  /** The ones the server refused, which wait for the person to take them again. */
  photosRefused: { id: string; failureCode: string | null }[];
}

/** Reads the queue once and answers what is left of any record's photos. */
export async function photosLeft(): Promise<(clientUuid: string) => PhotosLeft> {
  const waiting = await waitingByRecord();
  const back = await refused();
  return (clientUuid) => {
    const photosRefused = back
      .filter((p) => p.clientUuid === clientUuid)
      .map(({ id, failureCode }) => ({ id, failureCode }));
    return {
      photosWaiting: (waiting.get(clientUuid) ?? 0) - photosRefused.length,
      photosRefused,
    };
  };
}

/**
 * Lets one photo go from the phone, its bytes and its size with it; its record no longer waits
 * for it once nothing else of the record is left to upload.
 */
export async function drop(id: string): Promise<void> {
  const db = offlineDb();
  const row = await db.photos.get(id);
  if (!row) return;
  await db.transaction('rw', [db.photos, db.photoSizes], async () => {
    await db.photos.delete(id);
    await db.photoSizes.delete(id);
  });
  await settleRecord(row.clientUuid);
}

/** The person asks a failed photo to go again. */
export async function retryNow(id: string): Promise<void> {
  await patch(id, { state: 'pending', nextRetryAt: null, failureCode: null });
}
