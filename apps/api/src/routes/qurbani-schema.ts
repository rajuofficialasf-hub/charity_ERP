import {
  DONOR_APPROVALS,
  DONOR_FIELDS,
  DONOR_IMPORT_KINDS,
  DONOR_MESSAGE_STATUSES,
  DONOR_PURPOSES,
  DONOR_SOURCES,
  ROW_REFUSALS,
  ANIMAL_FLOW_STATES,
} from '@css/shared/qurbani';
import { FILE_SOURCES } from '@css/shared/files';
import { z } from 'zod';
import { sensitive } from '../access/field-mask.js';
import { DONOR_PHOTO_STATES } from '../services/qurbani/donors.js';

// The response shapes of the Qurbani routes; every donor's personal field carries the donor class,
// so a reader without the donor permissions gets it masked.

export const uuid = z.uuid();
// the mark is held on the schema object, so a marked field takes a schema of its own, never a shared one
const donor = <T extends z.ZodType>(schema: T) => sensitive(schema, 'donor.data');
const field = z.enum(DONOR_FIELDS);
const amount = z.string().nullable();

const previewRow = z.object({
  line: z.number().int(),
  status: z.enum(['taken', 'refused', 'already', 'probably']),
  reason: z.enum(ROW_REFUSALS).nullable(),
  name: donor(z.string().nullable()),
  transactionId: donor(z.string().nullable()),
  mobile: donor(z.string().nullable()),
  mobileUnreadable: z.boolean(),
  email: donor(z.string().nullable()),
  emailUnreadable: z.boolean(),
  amount,
  approvalStatus: z.enum(['approved', 'rejected']).nullable(),
  cowShares: z.number().int(),
  goats: z.number().int(),
  proposed: z.boolean(),
  mismatch: z.boolean(),
  needsCount: z.boolean(),
});

/** What an uploaded sheet would bring, row by row, before anything is saved. */
export const previewView = z.object({
  id: uuid,
  projectId: uuid,
  kind: z.enum(DONOR_IMPORT_KINDS),
  fileName: z.string(),
  expiresAt: z.string(),
  headers: z.array(z.string()),
  columns: z.partialRecord(field, z.number().int()),
  missing: z.array(field),
  unmatched: z.array(field),
  prices: z.object({ cowShare: amount, goat: amount }),
  summary: z.object({
    taken: z.number().int(),
    refused: z.number().int(),
    already: z.number().int(),
    probably: z.number().int(),
    needsCount: z.number().int(),
    mismatch: z.number().int(),
    cowShares: z.number().int(),
    goats: z.number().int(),
  }),
  rows: z.array(previewRow),
});

export const resultView = z.object({
  id: uuid,
  projectId: uuid,
  taken: z.number().int(),
  takenAsNew: z.number().int(),
  already: z.number().int(),
  probablySkipped: z.number().int(),
  refused: z.number().int(),
  donorIds: z.array(uuid),
});

/** One donor as the office reads them, with the animals holding the shares and the messages. */
export const donorView = z.object({
  id: uuid,
  projectId: uuid,
  source: z.enum(DONOR_SOURCES),
  transactionId: donor(z.string().nullable()),
  name: donor(z.string()),
  mobile: donor(z.string().nullable()),
  mobileUnreadable: z.boolean(),
  email: donor(z.string().nullable()),
  emailUnreadable: z.boolean(),
  amount: z.string(),
  purpose: z.enum(DONOR_PURPOSES).nullable(),
  cowShares: z.number().int(),
  goats: z.number().int(),
  sharesProposed: z.boolean(),
  mismatch: z.boolean(),
  approvalStatus: z.enum(DONOR_APPROVALS),
  approvedByName: z.string().nullable(),
  comment: donor(z.string().nullable()),
  placed: z.boolean(),
  cancelled: z.object({ at: z.string(), reason: z.string() }).nullable(),
  animals: z.array(
    z.object({
      id: uuid,
      type: z.enum(['cow', 'goat']),
      number: z.number().int(),
      shares: z.number().int(),
    }),
  ),
  messages: z.array(
    z.object({
      id: uuid,
      animalId: uuid,
      kind: z.string(),
      channel: z.string(),
      status: z.enum(DONOR_MESSAGE_STATUSES),
      sentAt: z.string().nullable(),
    }),
  ),
  photoNote: z
    .object({
      text: donor(z.string()),
      by: z.object({ id: uuid, name: z.string() }),
      at: z.string(),
    })
    .nullable(),
  photoState: z.enum(DONOR_PHOTO_STATES).nullable(),
  version: z.string(),
});

const place = z.object({ id: uuid, nameBn: z.string(), nameEn: z.string() });

/** One animal: its shares by donor (the donors' names in the donor class), volunteer, spot, step. */
export const animalView = z.object({
  id: uuid,
  projectId: uuid,
  type: z.enum(['cow', 'goat']),
  number: z.number().int(),
  totalShares: z.number().int(),
  taken: z.number().int(),
  free: z.number().int(),
  full: z.boolean(),
  state: z.enum(ANIMAL_FLOW_STATES),
  volunteer: z.object({ id: uuid, name: z.string(), mobile: z.string().nullable() }).nullable(),
  spot: z
    .object({ district: place.nullable(), upazila: place.nullable(), union: place.nullable() })
    .nullable(),
  shares: z.array(
    z.object({ donorId: donor(z.uuid()), name: donor(z.string()), shares: z.number().int() }),
  ),
  photos: z.array(z.object({ kind: z.enum(['animal', 'meat', 'packet']), fileId: uuid })),
  messages: z.array(z.object({ kind: z.string(), status: z.string(), count: z.number().int() })),
});

/** What one placement press did. */
export const placementView = z.object({
  placedDonors: z.number().int(),
  cows: z.number().int(),
  goats: z.number().int(),
  shares: z.number().int(),
  needsCount: z.array(z.object({ id: uuid, name: donor(z.string()) })),
});

/** What an allocation left: the animals asked for, and a warning per cow with free shares. */
export const allocationView = z.object({
  animals: z.array(animalView),
  warnings: z.array(
    z.object({
      animalId: uuid,
      type: z.enum(['cow', 'goat']),
      number: z.number().int(),
      free: z.number().int(),
    }),
  ),
});

const photoKind = z.enum(['animal', 'meat', 'packet']);

/** One of a volunteer's own animals: never a donor. */
export const ownAnimalView = z.object({
  id: uuid,
  type: z.enum(['cow', 'goat']),
  number: z.number().int(),
  totalShares: z.number().int(),
  taken: z.number().int(),
  state: z.enum(ANIMAL_FLOW_STATES),
  spot: animalView.shape.spot,
  photos: z.array(photoKind),
  missingPhotos: z.array(photoKind),
});

/** An animal's photos as the office checks them before the photo email. */
export const animalPhotosView = z.object({
  animalId: uuid,
  photos: z.array(
    z.object({
      kind: photoKind,
      fileId: uuid,
      mime: z.string(),
      source: z.enum(FILE_SOURCES),
      capturedAt: z.string().nullable(),
      uploadedAt: z.string(),
      uploadedByName: z.string().nullable(),
      virusScan: z.string(),
      flags: z.array(z.string()),
    }),
  ),
  missing: z.array(photoKind),
  sent: z.boolean(),
});

/** What one press of the pre-notification or the photo email left. */
export const donorMessagesView = z.object({
  animals: z.number().int(),
  queued: z.number().int(),
  noAddress: z.number().int(),
});

/** A donor's message queued again. */
export const donorMessageResendView = z.object({
  id: uuid,
  status: z.enum(DONOR_MESSAGE_STATUSES),
});
