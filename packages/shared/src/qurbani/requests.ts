import { z } from 'zod';
import { isAmount } from '../projects/budget.js';
import { DONOR_FIELDS, DONOR_IMPORT_KINDS } from './sheet.js';
import { DONOR_PURPOSES, MAX_DONOR_COUNT } from './shares.js';

const distinct = (ids: readonly string[]) => new Set(ids).size === ids.length;
const reason = z.string().trim().min(3).max(1000);
const donorCount = z.number().int().min(0).max(MAX_DONOR_COUNT);
const someCount = (v: { cowShares: number; goats: number }) => v.cowShares + v.goats > 0;

export const donorImportKindSchema = z.enum(DONOR_IMPORT_KINDS);

/** The official's choice of a column for a field the import could not find by name. */
export const donorImportColumnsSchema = z.strictObject({
  columns: z.partialRecord(z.enum(DONOR_FIELDS), z.number().int().min(0).max(199)),
});
export type DonorImportColumns = z.infer<typeof donorImportColumnsSchema>;

/** The confirm of an import: the lines shown as probably already in that are taken as new donors. */
export const donorImportConfirmSchema = z.strictObject({
  newLines: z.array(z.number().int().min(2).max(6000)).max(5000).default([]),
});
export type DonorImportConfirm = z.infer<typeof donorImportConfirmSchema>;

/** A donor entered by hand on the system's own form; the official who writes it is the approver. */
export const donorCreateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(500),
    mobile: z.string().trim().max(40).optional(),
    email: z.string().trim().max(254).optional(),
    amount: z
      .string()
      .trim()
      .refine((a) => isAmount(a), 'validation.failed'),
    purpose: z.enum(DONOR_PURPOSES).optional(),
    transactionId: z.string().trim().min(1).max(200).optional(),
    cowShares: donorCount,
    goats: donorCount,
    comment: z.string().trim().max(1000).optional(),
  })
  .refine(someCount, { message: 'qurbani.count_required', path: ['cowShares'] });
export type DonorCreate = z.infer<typeof donorCreateSchema>;

/** A donor's counts changed before placement. */
export const donorSharesSchema = z
  .strictObject({ cowShares: donorCount, goats: donorCount })
  .refine(someCount, { message: 'qurbani.count_required', path: ['cowShares'] });
export type DonorShares = z.infer<typeof donorSharesSchema>;

export const donorCancelSchema = z.strictObject({ reason });

/** The most animals one request gives a volunteer or one press tells the donors of. */
export const ANIMALS_PER_REQUEST = 100;

const animalIds = z
  .array(z.uuid())
  .min(1)
  .max(ANIMALS_PER_REQUEST)
  .refine(distinct, 'each animal once');

/** Animals given to a volunteer with the Qurbani spot. */
export const animalAllocationSchema = z.strictObject({
  animalIds,
  spot: z.strictObject({ districtId: z.uuid(), upazilaId: z.uuid(), unionId: z.uuid() }),
});
export type AnimalAllocation = z.infer<typeof animalAllocationSchema>;

export const animalDeallocateSchema = z.strictObject({ reason });

export const DONOR_MESSAGE_KINDS = ['pre_notification', 'animal_photos'] as const;
export type DonorMessageKind = (typeof DONOR_MESSAGE_KINDS)[number];

/** The office's press: tell the donors of the chosen animals, or send them the photos. */
export const donorMessageSendSchema = z.strictObject({
  kind: z.enum(DONOR_MESSAGE_KINDS),
  animalIds,
});
export type DonorMessageSend = z.infer<typeof donorMessageSendSchema>;
