import { z } from 'zod';
import { pageQueryFields } from '../paging.js';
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

/** The longest comment on why a donor's photos could not reach them. */
export const PHOTO_NOTE_MAX = 500;

/** An official's comment on why a donor's photos could not reach them. */
export const donorPhotoNoteSchema = z.strictObject({
  text: z.string().trim().min(3).max(PHOTO_NOTE_MAX),
});
export type DonorPhotoNote = z.infer<typeof donorPhotoNoteSchema>;

export const DONOR_SOURCES = ['ssl_sheet', 'cash_form', 'manual'] as const;
export type DonorSource = (typeof DONOR_SOURCES)[number];
export const DONOR_APPROVALS = ['pending', 'approved', 'rejected'] as const;
/** Where a donor's message stands; `no_address` when the donor has neither a mobile nor an email. */
export const DONOR_MESSAGE_STATUSES = [
  'queued',
  'sending',
  'sent',
  'failed',
  'dry_run',
  'suppressed',
  'no_address',
] as const;
export type DonorMessageStatus = (typeof DONOR_MESSAGE_STATUSES)[number];
const yesNo = z.enum(['yes', 'no']);

/** The donor list of a session: a search by name, mobile or transaction id, and its filters. */
export const donorsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  source: z.enum(DONOR_SOURCES).optional(),
  approval: z.enum(DONOR_APPROVALS).optional(),
  placed: yesNo.optional(),
  cancelled: yesNo.optional(),
  /** Donors with at least one message in this state. */
  message: z.enum(DONOR_MESSAGE_STATUSES).optional(),
  /** The donors the close still waits for (neither each photo email sent nor a comment), or the rest. */
  photoPending: yesNo.optional(),
  ...pageQueryFields({ limit: 25, maxLimit: 100, maxPage: 1000 }),
});
export type DonorsQuery = z.infer<typeof donorsQuerySchema>;

/** The steps of an animal's work, from its creation to the photos sent and its voucher. */
export const ANIMAL_FLOW_STATES = [
  'imported',
  'animal_allocated',
  'notified',
  'photos_sent',
  'voucher',
] as const;
export type AnimalFlowState = (typeof ANIMAL_FLOW_STATES)[number];
/** An animal past these steps has had its donors told: it is never filled again. */
export const TOLD_STATES: readonly AnimalFlowState[] = ['notified', 'photos_sent', 'voucher'];

/** The animal list of a session: by kind, step, allocation, volunteer, spot and fullness. */
export const animalsQuerySchema = z.strictObject({
  type: z.enum(['cow', 'goat']).optional(),
  state: z.enum(ANIMAL_FLOW_STATES).optional(),
  allocated: yesNo.optional(),
  volunteerId: z.uuid().optional(),
  /** The spot's district, upazila or union. */
  spotId: z.uuid().optional(),
  full: yesNo.optional(),
  ...pageQueryFields({ limit: 25, maxLimit: 100, maxPage: 1000 }),
});
export type AnimalsQuery = z.infer<typeof animalsQuerySchema>;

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

/** The three photos of an animal, in the order they are taken. */
export const ANIMAL_PHOTO_KINDS = ['animal', 'meat', 'packet'] as const;
export type AnimalPhotoKind = (typeof ANIMAL_PHOTO_KINDS)[number];

/** Once its photos went to the donors an animal stays with its volunteer and its photos. */
export const PHOTOS_GONE: readonly AnimalFlowState[] = ['photos_sent', 'voucher'];
/** Whether an animal in this step had its photos sent to its donors. */
export const photosGone = (state: string): boolean =>
  (PHOTOS_GONE as readonly string[]).includes(state);
/** Whether the donors of an animal in this step were told of it. */
export const donorsTold = (state: string): boolean =>
  (TOLD_STATES as readonly string[]).includes(state);

export const DONOR_MESSAGE_KINDS = ['pre_notification', 'animal_photos'] as const;
export type DonorMessageKind = (typeof DONOR_MESSAGE_KINDS)[number];

/**
 * The office's press: tell the donors of the chosen animals, or send them the photos. The photo
 * email names the photo files the office checked, so a photo replaced since is not sent unseen.
 */
export const donorMessageSendSchema = z
  .strictObject({
    kind: z.enum(DONOR_MESSAGE_KINDS),
    animalIds,
    fileIds: z
      .array(z.uuid())
      .min(1)
      .max(ANIMALS_PER_REQUEST * ANIMAL_PHOTO_KINDS.length)
      .refine(distinct, 'each photo once')
      .optional(),
  })
  .refine((body) => (body.kind === 'animal_photos') === (body.fileIds !== undefined), {
    path: ['fileIds'],
    message: 'the photo email names the photos checked, and only it',
  });
export type DonorMessageSend = z.infer<typeof donorMessageSendSchema>;
