import { z } from 'zod';
import {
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
