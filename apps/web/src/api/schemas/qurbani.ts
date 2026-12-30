import { z } from 'zod';
import { FILE_SOURCES } from '@css/shared/files';
import {
  ANIMAL_FLOW_STATES,
  ANIMAL_PHOTO_KINDS,
  DONOR_APPROVALS,
  DONOR_FIELDS,
  DONOR_IMPORT_KINDS,
  DONOR_MESSAGE_STATUSES,
  DONOR_PURPOSES,
  DONOR_SOURCES,
  ROW_REFUSALS,
} from '@css/shared/qurbani';
import { tabPageOf } from './common';

const field = z.enum(DONOR_FIELDS);
const animalType = z.enum(['cow', 'goat']);

/** One row of an uploaded donor sheet as the import would take it (contract `DonorImportPreview`). */
export const donorPreviewRowSchema = z.object({
  line: z.number().int(),
  status: z.enum(['taken', 'refused', 'already', 'probably']),
  reason: z.enum(ROW_REFUSALS).nullable(),
  name: z.string().nullable(),
  transactionId: z.string().nullable(),
  mobile: z.string().nullable(),
  mobileUnreadable: z.boolean(),
  email: z.string().nullable(),
  emailUnreadable: z.boolean(),
  amount: z.string().nullable(),
  approvalStatus: z.enum(['approved', 'rejected']).nullable(),
  cowShares: z.number().int(),
  goats: z.number().int(),
  /** The counts were proposed from the amount and the session's prices. */
  proposed: z.boolean(),
  /** The written counts do not match the amount. */
  mismatch: z.boolean(),
  /** No count could be read or proposed: the office gives it before the placement. */
  needsCount: z.boolean(),
});
export type DonorPreviewRow = z.infer<typeof donorPreviewRowSchema>;

/** What an uploaded sheet would bring, before anything is saved. */
export const donorPreviewSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  kind: z.enum(DONOR_IMPORT_KINDS),
  fileName: z.string(),
  expiresAt: z.string(),
  headers: z.array(z.string()),
  columns: z.partialRecord(field, z.number().int()),
  /** Required fields whose column was not found by its name. */
  missing: z.array(field),
  /** Optional fields whose column was not found by its name. */
  unmatched: z.array(field),
  prices: z.object({ cowShare: z.string().nullable(), goat: z.string().nullable() }),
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
  rows: z.array(donorPreviewRowSchema),
});
export type DonorPreview = z.infer<typeof donorPreviewSchema>;

/** What the confirm of an import saved. */
export const donorImportResultSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  taken: z.number().int(),
  takenAsNew: z.number().int(),
  already: z.number().int(),
  probablySkipped: z.number().int(),
  refused: z.number().int(),
  donorIds: z.array(z.uuid()),
});
export type DonorImportResult = z.infer<typeof donorImportResultSchema>;

/** One donor of a session with the animals holding their shares and their messages. */
export const donorSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  source: z.enum(DONOR_SOURCES),
  transactionId: z.string().nullable(),
  name: z.string(),
  mobile: z.string().nullable(),
  mobileUnreadable: z.boolean(),
  email: z.string().nullable(),
  emailUnreadable: z.boolean(),
  amount: z.string(),
  purpose: z.enum(DONOR_PURPOSES).nullable(),
  cowShares: z.number().int(),
  goats: z.number().int(),
  sharesProposed: z.boolean(),
  mismatch: z.boolean(),
  approvalStatus: z.enum(DONOR_APPROVALS),
  approvedByName: z.string().nullable(),
  comment: z.string().nullable(),
  placed: z.boolean(),
  cancelled: z.object({ at: z.string(), reason: z.string() }).nullable(),
  animals: z.array(
    z.object({
      id: z.uuid(),
      type: animalType,
      number: z.number().int(),
      shares: z.number().int(),
    }),
  ),
  messages: z.array(
    z.object({
      id: z.uuid(),
      animalId: z.uuid(),
      kind: z.string(),
      channel: z.string(),
      status: z.enum(DONOR_MESSAGE_STATUSES),
      sentAt: z.string().nullable(),
    }),
  ),
  /** Why the photos of the donor's animals could not reach them, as an official wrote it. */
  photoNote: z
    .object({ text: z.string(), by: z.object({ id: z.uuid(), name: z.string() }), at: z.string() })
    .nullable(),
  /** Where the donor stands with the photos as the close counts them; none when not counted. */
  photoState: z.enum(['sent', 'noted', 'pending']).nullable(),
  version: z.string(),
});
export type Donor = z.infer<typeof donorSchema>;
export const donorPageSchema = tabPageOf(donorSchema);
export type DonorPage = z.infer<typeof donorPageSchema>;

/** What one placement press did. */
export const placementSchema = z.object({
  placedDonors: z.number().int(),
  cows: z.number().int(),
  goats: z.number().int(),
  shares: z.number().int(),
  /** The approved donors left out because they have no count yet. */
  needsCount: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type Placement = z.infer<typeof placementSchema>;

const photoKind = z.enum(ANIMAL_PHOTO_KINDS);
const place = z.object({ id: z.uuid(), nameBn: z.string(), nameEn: z.string() });

/** One animal of a session: its shares by donor, its volunteer, spot, step, photos and messages. */
export const animalSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: animalType,
  number: z.number().int(),
  totalShares: z.number().int(),
  taken: z.number().int(),
  free: z.number().int(),
  full: z.boolean(),
  state: z.enum(ANIMAL_FLOW_STATES),
  volunteer: z.object({ id: z.uuid(), name: z.string(), mobile: z.string().nullable() }).nullable(),
  spot: z
    .object({ district: place.nullable(), upazila: place.nullable(), union: place.nullable() })
    .nullable(),
  shares: z.array(z.object({ donorId: z.uuid(), name: z.string(), shares: z.number().int() })),
  photos: z.array(z.object({ kind: photoKind, fileId: z.uuid() })),
  messages: z.array(z.object({ kind: z.string(), status: z.string(), count: z.number().int() })),
});
export type Animal = z.infer<typeof animalSchema>;
export const animalPageSchema = tabPageOf(animalSchema);
export type AnimalPage = z.infer<typeof animalPageSchema>;

/** What an allocation left: the animals given, and a warning per cow with free shares. */
export const allocationSchema = z.object({
  animals: z.array(animalSchema),
  warnings: z.array(
    z.object({
      animalId: z.uuid(),
      type: animalType,
      number: z.number().int(),
      free: z.number().int(),
    }),
  ),
});
export type Allocation = z.infer<typeof allocationSchema>;

/** An animal's photos as the office checks them before the photo email. */
export const animalPhotosSchema = z.object({
  animalId: z.uuid(),
  photos: z.array(
    z.object({
      kind: photoKind,
      fileId: z.uuid(),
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
export type AnimalPhotos = z.infer<typeof animalPhotosSchema>;

/** What one press of the pre-notification or the photo email left. */
export const donorMessagesResultSchema = z.object({
  animals: z.number().int(),
  queued: z.number().int(),
  noAddress: z.number().int(),
});
export type DonorMessagesResult = z.infer<typeof donorMessagesResultSchema>;

/** A donor's failed message queued again. */
export const donorMessageResendSchema = z.object({
  id: z.uuid(),
  status: z.enum(DONOR_MESSAGE_STATUSES),
});
