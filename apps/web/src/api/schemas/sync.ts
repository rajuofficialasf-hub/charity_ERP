import type { LocationView } from '@css/shared';
import { PROGRESS_OUTCOMES, STAGE_STATUSES, STAGED_WORKFLOWS } from '@css/shared/construction';
import { money } from '@css/shared/projects';
import { courierAddressSchema } from '@css/shared/distribution';
import type { SyncBatchResponse } from '@css/shared/sync';
import { SYNC_RESULTS } from '@css/shared/sync';
import { z } from 'zod';
import { bilingual, dateTime } from './common';
import { applicationFormSchema, applicationSummarySchema } from './applications';
import { myProjectSchema } from './projects';

/** One row of the locations master as the phone keeps it (`GET /locations/all`). */
export const locationViewSchema = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  level: z.string(),
  code: z.string(),
  name: bilingual,
  postCode: z.string().nullable(),
  active: z.boolean(),
}) satisfies z.ZodType<LocationView>;

/** What the server did with each record of an offline batch (`POST /sync/batch`). */
export const syncBatchResponseSchema = z.object({
  serverTime: dateTime,
  results: z.array(
    z.object({
      clientUuid: z.uuid(),
      result: z.enum(SYNC_RESULTS),
      code: z.string().nullable().optional(),
      params: z.record(z.string(), z.string()).optional(),
      serverId: z.uuid().nullable().optional(),
      groupActivityId: z.uuid().nullable().optional(),
      status: z.string().nullable().optional(),
      pendingPhotos: z.number().int().optional(),
      conflict: z
        .object({ kept: z.enum(['server', 'client']), serverValue: z.unknown().optional() })
        .optional(),
    }),
  ),
}) satisfies z.ZodType<SyncBatchResponse>;

const dateOnly = z.iso.date();

/** A dispatch of packages to the volunteer, with its receipt once confirmed. */
export const ownDispatchSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  quantity: z.number().int(),
  dispatchedOn: dateOnly,
  courierAddress: courierAddressSchema.nullable().catch(null),
  note: z.string().nullable(),
  receipt: z
    .object({
      receivedQuantity: z.number().int(),
      receivedOn: dateOnly,
      plannedOn: dateOnly,
      shortfallReason: z.string().nullable(),
    })
    .nullable(),
});

/** What today's distribution of one project needs on the phone. */
export const distributionSetSchema = z.object({
  projectId: z.uuid(),
  /** The work is counted in saplings, not packages; an older server sends none. */
  countsUnits: z.boolean().default(false),
  photoRule: z.enum(['group', 'individual', 'both', 'per_application_type']),
  photoSource: z.enum(['camera_only', 'camera_or_gallery']),
  packageItems: z.array(z.object({ code: z.string(), label: bilingual })),
  /** The volunteer's approved applications still waiting for a package, with only the name and village. */
  waiting: z.array(
    z.object({
      applicationId: z.uuid(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
      village: z.string().nullable(),
      outcome: z.string().nullable(),
      /** On tree planting the kind of the place, which names the row's photo. */
      kindCode: z.string().nullable().default(null),
      /** On work counted in units, the number approved and the number earlier rows gave. */
      approvedUnits: z.number().int().nullable().default(null),
      givenUnits: z.number().int().nullable().default(null),
    }),
  ),
  dispatches: z.array(ownDispatchSchema),
});
export type DistributionSet = z.infer<typeof distributionSetSchema>;

/** The houses a paid volunteer looks after on one construction project, with where each stands. */
export const constructionSetSchema = z.object({
  projectId: z.uuid(),
  /** The workflow of the work, a house's or a tube well's; an older server sends none. */
  stagedWork: z.enum(STAGED_WORKFLOWS).default('construction'),
  photoSource: z.enum(['camera_only', 'camera_or_gallery']),
  stages: z.array(z.object({ key: z.string(), label: bilingual })),
  /** The types a stuck stage's problem may carry; none while the issue log is off. */
  issueTypes: z.array(z.object({ code: z.string(), label: bilingual })),
  houses: z.array(
    z.object({
      applicationId: z.uuid(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
      village: z.string().nullable(),
      receiverName: z.string().nullable().default(null),
      status: z.string(),
      stages: z.array(z.object({ key: z.string(), status: z.enum(STAGE_STATUSES) })),
      currentStage: z.string().nullable(),
      mayRecord: z.boolean(),
      stuckIssueOpen: z.boolean(),
      /**
       * A tube well's money, the volunteer's own: the advances, the vouchers sent and not sent
       * back, and what is still to give back; null for a house.
       */
      money: z
        .object({
          advances: money,
          vouchers: money,
          outstanding: money,
          // a voucher sent back to give again; a set kept before the flag came reads as none
          returned: z.boolean().default(false),
        })
        .nullable()
        .default(null),
      lastUpdate: z
        .object({
          id: z.uuid(),
          stage: z.string(),
          outcome: z.enum(PROGRESS_OUTCOMES),
          on: dateOnly,
          /** The volunteer's own, which they may take back on its day. */
          own: z.boolean(),
        })
        .nullable(),
    }),
  ),
});
export type ConstructionSet = z.infer<typeof constructionSetSchema>;

/** What telling a problem of one project needs: the types, and the houses it may be about. */
export const issueSetSchema = z.object({
  projectId: z.uuid(),
  photoSource: z.enum(['camera_only', 'camera_or_gallery']),
  types: z.array(z.object({ code: z.string(), label: bilingual })),
  houses: z.array(
    z.object({
      applicationId: z.uuid(),
      appNo: z.string().nullable(),
      beneficiaryName: z.string().nullable(),
    }),
  ),
});
export type IssueSet = z.infer<typeof issueSetSchema>;

/**
 * The tree planting applications of one project given to the volunteer that wait for their visit,
 * with what finding the place needs and never an identity number.
 */
export const visitSetSchema = z.object({
  projectId: z.uuid(),
  photoSource: z.enum(['camera_only', 'camera_or_gallery']),
  applications: z.array(
    z.object({
      applicationId: z.uuid(),
      appNo: z.string().nullable(),
      status: z.string(),
      beneficiaryName: z.string().nullable(),
      mobile: z.string().nullable(),
      village: z.string().nullable(),
      kindCode: z.string().nullable(),
      requestedUnits: z.number().int().nullable(),
      /** The office's reason for another visit, while that request waits for a new visit. */
      revisitComment: z.string().nullable(),
      /** A visit that counts is on the server: the decision is the office's now. */
      visited: z.boolean(),
      /** The volunteer's visit approves or rejects the application by itself. */
      decides: z.boolean(),
    }),
  ),
});
export type VisitSet = z.infer<typeof visitSetSchema>;

const animalPlace = z.object({ id: z.uuid(), nameBn: z.string(), nameEn: z.string() });
const animalPhotoKind = z.enum(['animal', 'meat', 'packet']);

/** The Qurbani animals of one session given to the volunteer, never with a word of their donors. */
export const animalSetSchema = z.object({
  projectId: z.uuid(),
  animals: z.array(
    z.object({
      animalId: z.uuid(),
      type: z.enum(['cow', 'goat']),
      number: z.number().int(),
      totalShares: z.number().int(),
      taken: z.number().int(),
      spot: z
        .object({
          district: animalPlace.nullable(),
          upazila: animalPlace.nullable(),
          union: animalPlace.nullable(),
        })
        .nullable(),
      /** The photos the server holds. */
      photos: z.array(animalPhotoKind),
      missingPhotos: z.array(animalPhotoKind),
      /** The photos went to the donors: none is taken or replaced any more. */
      photosSent: z.boolean(),
    }),
  ),
});
export type AnimalSet = z.infer<typeof animalSetSchema>;
export type AnimalOnPhone = AnimalSet['animals'][number];

/** The data set the server answers for a phone (`GET /sync/snapshot`), one page at a time. */
export const snapshotViewSchema = z.object({
  serverTime: dateTime,
  nextSince: z.string(),
  nextAfterId: z.string().nullable(),
  hasMore: z.boolean(),
  projects: z.array(myProjectSchema),
  /** The published application form of each project, each with its project. */
  formVersions: z.array(applicationFormSchema.extend({ projectId: z.uuid() })),
  applications: z.array(applicationSummarySchema),
  /** Every own application the server still lists: the phone drops what is missing here. */
  applicationIds: z.array(z.uuid()),
  /** Each distribution project the volunteer works on, for today's distribution offline. */
  // an older server sends none while an update rolls out
  distribution: z.array(distributionSetSchema).default([]),
  /** Each construction project with the volunteer's houses, for the day's progress offline. */
  construction: z.array(constructionSetSchema).default([]),
  /** Each project whose issue log the volunteer may write to, for a problem told offline. */
  issues: z.array(issueSetSchema).default([]),
  /** Each tree planting project with the applications waiting for the volunteer's visit. */
  visits: z.array(visitSetSchema).default([]),
  /** Each Qurbani session with the animals the volunteer holds, for their photos taken offline. */
  animals: z.array(animalSetSchema).default([]),
  /** The running projects whose rules wait for a consent: their unsent work stays on the phone. */
  waitingConsentProjectIds: z.array(z.uuid()).default([]),
  locationsVersion: z.string(),
});
export type SnapshotView = z.infer<typeof snapshotViewSchema>;
