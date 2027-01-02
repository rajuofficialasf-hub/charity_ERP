import { MOBILE_KEPT } from './approved-mobile.js';
import { COMMENT_REASONS } from './decision-rules.js';
import { unlockView } from './unlocks.js';
import { applicationWorkerSchema } from './work-assignments.js';
import { applicationAdvancesSchema } from './advances.js';
import { applicationExamsSchema } from './exams.js';
import { houseReceiverSchema } from './construction-receiver.js';
import { applicationVisitSchema } from './visits.js';
import { answerValueSchema } from '@css/shared';
import { APPLICATION_STATES, unitsSchema } from '@css/shared';
import { REFERRAL_STATES } from '@css/shared/media';
import { STAGED_WORKFLOWS } from '@css/shared/construction';
import { REPORTED_STATUSES, STATUS_REPORT_DECISIONS } from '@css/shared/distribution';
import { z } from 'zod';
import { sensitive } from '../access/field-mask.js';
import { versionView } from '../routes/forms.js';
import type { FormVersionView } from '../services/forms.js';
import { DUPLICATE_RULES } from '../services/beneficiary-merge-candidates.js';
import { helpSummarySchema } from '../services/help-history.js';
import { applicationMediaView } from '../services/media-referrals.js';

/** The class of the official section and of the office's own texts (permissions.yaml). */
export const OFFICIAL_SECTION = 'application.official_section';
/** The person's identity number and their contact (permissions.yaml, the protected field classes). */
export const BENEFICIARY_NID = 'beneficiary.nid';
export const BENEFICIARY_CONTACT = 'beneficiary.contact';
/** The person's details beside the name, among them the father's or husband's name. */
export const BENEFICIARY_PROFILE_DETAIL = 'beneficiary.profile_detail';
/** The person's applications elsewhere and how often they were helped. */
export const APPLICATION_HISTORY = 'beneficiary.application_history';
/**
 * The flag of an entry that waits because a person without a document looks like a blocked one
 * (the same name, father's or husband's name and village in the union): the office's to read.
 */
export const BLOCKED_NAME_MATCH = 'blocked_name_match';

const uuid = z.uuid();

const amount = z.string().regex(/^-?\d+\.\d{2}$/);
const zakatChoice = z.enum(['eligible', 'not_eligible']);
/** The zakat assessment of an application, for the office (contract `ApplicationZakat`). */
export const applicationZakatSchema = z.object({
  totalAssets: amount.nullable(),
  totalDebts: amount.nullable(),
  netAssets: amount.nullable(),
  nisab: z.object({ versionId: uuid, value: amount, effectiveFrom: z.iso.date() }).nullable(),
  proposal: zakatChoice.nullable(),
  decision: zakatChoice.nullable(),
  decidedBy: z.object({ id: uuid, name: z.string() }).nullable(),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
  comment: z.string().nullable(),
  /** Whether the reader is the approving আলেম who may decide now. */
  mayDecide: z.boolean(),
});
export type ApplicationZakat = z.infer<typeof applicationZakatSchema>;
/** An official named on the record from the assignments (contract `AssignedOfficial`). */
const assignedOfficial = () =>
  z.object({ id: uuid, name: z.string(), mobile: z.string().nullable() }).nullable();
export type AssignedOfficial = NonNullable<z.infer<ReturnType<typeof assignedOfficial>>>;
const nullableUuid = z.uuid().nullable();

/** One answer as the record stores it and the client sends it. */
export const answerView = z.object({
  fieldKey: z.string(),
  repeatIndex: z.int().min(0),
  value: answerValueSchema,
});

/** The row of the list (contract `ApplicationSummary`). */
export const applicationSummary = z.object({
  id: uuid,
  appNo: z.string().nullable(),
  projectId: uuid,
  beneficiaryId: nullableUuid,
  beneficiaryName: z.string().nullable(),
  /**
   * Whether the person's profile holds an identity document, and a mobile of their own; null
   * before a profile is bound and for a viewer who may not know.
   */
  hasDocument: z.boolean().nullable(),
  hasMobile: z.boolean().nullable(),
  ownerVolunteerId: nullableUuid,
  /**
   * On work counted in units (tree planting): the kind the applicant chose, the units asked and
   * the units fixed at the approval; null elsewhere and until each is known.
   */
  kindCode: z.string().nullable(),
  requestedUnits: z.int().nullable(),
  approvedUnits: z.int().nullable(),
  status: z.enum(APPLICATION_STATES),
  stage: z.string().nullable(),
  outcome: z.string().nullable(),
  flags: z.array(z.string()),
  totalScore: sensitive(z.number().nullable(), OFFICIAL_SECTION),
  districtId: uuid,
  unionId: uuid,
  /** The area's names, so a list names it without reading the locations. */
  districtName: z.object({ bn: z.string(), en: z.string() }),
  unionName: z.object({ bn: z.string(), en: z.string() }),
  submittedAt: z.string().nullable(),
  waitingDays: z.int().nullable(),
  /** Photo slots an offline record still waits for; the office sees the record without them. */
  pendingPhotos: z.int().min(0),
  /** A placard or a voucher of its purchase was sent back and not sent again yet. */
  evidenceReturned: z.boolean(),
  /**
   * The state of the application's referral to the Media Team, on the office's list for an
   * official who would see it on the record; absent otherwise.
   */
  mediaState: z.enum(REFERRAL_STATES).optional(),
  /** The version of the row, carried back by a bulk action's row as its If-Match. */
  etag: z.string(),
});
export type ApplicationSummary = z.infer<typeof applicationSummary>;

const familyWarning = z.object({
  beneficiaryId: uuid,
  benNo: z.string(),
  name: z.string(),
  matchedOn: z.array(z.enum(['mobile', 'union_village_father'])),
});

/** Another profile a signal names, only where the viewer may open it. */
const personRef = z.object({ beneficiaryId: uuid, benNo: z.string(), name: z.string() });

/** How sure a person signal is; an entry the viewer may not open carries this alone. */
const signalLevel = z.object({ level: z.enum(['probable']) });

/**
 * The applicant is probably a member an earlier beneficiary listed in their family: the head and
 * every relationship its list gives, or the level alone where the viewer may not open the head.
 */
const familyMemberSignal = z.union([
  signalLevel.extend({
    relationships: z.array(
      z.object({
        code: z.string(),
        name: z.object({ bn: z.string(), en: z.string() }).nullable(),
      }),
    ),
    head: personRef,
  }),
  signalLevel,
]);

/**
 * The applicant's profile and another one probably are one person (an open probable pair): the
 * rules and the other profile, or the level alone where the viewer may not compare the two.
 */
const samePersonSignal = z.union([
  signalLevel.extend({ matchedOn: z.array(z.enum(DUPLICATE_RULES)), other: personRef }),
  signalLevel,
]);

/**
 * The record (contract `Application`): the answers of the caller's audience, the office's reason
 * and the zakat figures for the office only, the family warnings at review, and the actions the
 * caller may take now.
 */
export const applicationView = applicationSummary.extend({
  formVersionId: uuid,
  candidateBeneficiaryId: nullableUuid,
  createdByUserId: nullableUuid,
  /** The device time the record was made, when it came from a phone; its late or stale flags say why it waits. */
  clientCreatedAt: z.string().nullable(),
  identityKind: z.enum(['nid', 'birth_reg', 'none']).nullable(),
  /**
   * Whether the father's or husband's name is the father's or the husband's: the profile's, else
   * the application's own answer; null where neither says.
   */
  guardianRelationCode: sensitive(z.string().nullable(), BENEFICIARY_PROFILE_DETAIL),
  rejectionMessage: z.string().nullable(),
  answers: z.array(answerView),
  reviewedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  decisionComment: sensitive(z.string().nullable(), OFFICIAL_SECTION),
  /**
   * The project's review checklist with the answers given on this application, the office's only:
   * each item with its answer, its comment, and who answered and when, or none yet.
   */
  reviewChecklist: sensitive(
    z
      .object({
        required: z.boolean(),
        items: z.array(
          z.object({
            code: z.string(),
            label: z.object({ bn: z.string(), en: z.string() }),
            result: z.enum(['ok', 'problem']).nullable(),
            comment: z.string().nullable(),
            checkedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
            checkedAt: z.string().nullable(),
          }),
        ),
      })
      .nullable(),
    OFFICIAL_SECTION,
  ),
  /** The priority score's breakdown, frozen with the score at the decision. */
  scoreItems: sensitive(
    z
      .array(
        z.object({
          key: z.string(),
          label: z.object({ bn: z.string(), en: z.string() }).optional(),
          input: z.unknown(),
          max_points: z.number(),
          points: z.number(),
        }),
      )
      .nullable(),
    OFFICIAL_SECTION,
  ),
  zakat: sensitive(applicationZakatSchema.nullable(), OFFICIAL_SECTION),
  /** With a zakat assessment: the Project Executive of the application's area. */
  implementingOfficer: sensitive(assignedOfficial(), OFFICIAL_SECTION),
  /** With a zakat assessment: the Official দায়ী who decided it, once decided. */
  approvingAlem: sensitive(assignedOfficial(), OFFICIAL_SECTION),
  /** The field visits of the application, for the office only, oldest first. */
  visits: sensitive(z.array(applicationVisitSchema).nullable(), OFFICIAL_SECTION),
  /** Whether the reader may record a field visit now: an official the visit permission reaches. */
  mayVisit: z.boolean(),
  /**
   * On tree planting: the office's open request for another visit, which no approval passes until
   * a visit follows it; null when none was asked. The reader may see the application.
   */
  revisit: z
    .object({
      requestedAt: z.iso.datetime({ offset: true }),
      requestedBy: z.object({ id: z.uuid(), name: z.string() }),
      comment: z.string(),
    })
    .nullable(),
  /**
   * On tree planting: whether the visit an approval waits for is in (the newest after any request
   * for another, recommending no other, with a photo stored); null on other workflows.
   */
  visitRecorded: z.boolean().nullable(),
  /** Whether the reader may ask for another visit now (tree planting, the final approval). */
  mayAskRevisit: z.boolean(),
  /** The family's দায়ী of an approved application, once one is given. */
  daee: applicationWorkerSchema.nullable(),
  /** The paid volunteer who writes the progress of a house; null on other workflows. */
  paidVolunteer: applicationWorkerSchema.nullable(),
  /** Whether this is an approved house of a construction project, which needs both people. */
  isHouse: z.boolean(),
  /**
   * The stage by stage work an approved application is, by its project's workflow: a house, a
   * tube well; null for every other application.
   */
  stagedWork: z.enum(STAGED_WORKFLOWS).nullable(),
  /** Who receives the house once its owner died or moved away; null while that is the owner. */
  houseReceiver: houseReceiverSchema.nullable(),
  /** Whether the reader may give a house its paid volunteer and its দায়ী now. */
  mayAssignWorkers: z.boolean(),
  /** Whether the reader may give the family a দায়ী now: an official `daee.assign` reaches. */
  mayAssignDaee: z.boolean(),
  /** Whether the reader may give an entry waiting for verification a volunteer of the project. */
  mayGiveVolunteer: z.boolean(),
  /** The family's initial and final exams, on a template that holds them; null elsewhere. */
  exams: applicationExamsSchema.nullable(),
  /**
   * The advances sent for an application whose work is paid ahead (a tube well), for the
   * volunteer who holds it and a reader of the project's money; null for anyone else and on
   * other workflows.
   */
  advances: applicationAdvancesSchema.nullable(),
  familyDuplicateWarnings: z.array(familyWarning),
  /** The earlier families that probably hold the person as a member; the office only. */
  familyMemberSignals: z.array(familyMemberSignal),
  /** How many such families there are in all, also beyond the ones listed. */
  familyMemberSignalsTotal: z.number().int(),
  /**
   * The mobile the caller's approval would write to the known person's profile: the profile's
   * number, the application's, and why it would stay on the application instead (null when it is
   * written). Null when the application gives no other number; for an official who sees the
   * contact only.
   */
  profileMobileChange: sensitive(
    z
      .object({
        from: z.string().nullable(),
        to: z.string(),
        kept: z.enum(MOBILE_KEPT).nullable(),
      })
      .nullable(),
    BENEFICIARY_CONTACT,
  ),
  /** The person's open probable pairs with another profile; the office only. */
  samePersonSignals: z.array(samePersonSignal),
  /** How many such pairs there are in all, also beyond the ones listed. */
  samePersonSignalsTotal: z.number().int(),
  /**
   * The same person's other sent applications in this project, on a profile merged with this
   * one; each named only where the caller reaches it, else all three fields null. The office only.
   */
  mergedTwins: z.array(
    z.object({
      applicationId: z.uuid().nullable(),
      appNo: z.string().nullable(),
      status: z.string().nullable(),
    }),
  ),
  /**
   * How often the person was helped before, by the other applications of the person and of a
   * profile merged into them, as the profile counts it; null before a person is bound.
   */
  helpedBefore: sensitive(helpSummarySchema().nullable(), APPLICATION_HISTORY),
  availableActions: z.array(z.string()),
  /** The comments the office's decisions would ask for now, by action; empty for a volunteer. */
  decisionHints: z.record(z.string(), z.array(z.enum(COMMENT_REASONS))),
  /** The unlocks of the application waiting for a step, as the caller may see them. */
  unlocks: z.array(unlockView),
  /** Whether the caller may open an answer of this application for correction now. */
  mayUnlock: z.boolean(),
  /** Its referral to the Media Team, for the referrer's scope and the directors; never moves the state. */
  media: applicationMediaView.nullable(),
  /** Whether the caller may refer it to the Media Team now (or send a returned referral again). */
  mayReferToMedia: z.boolean(),
  /**
   * The latest death or relocation a volunteer reported on the distribution day, and its decision;
   * only for the officials who work on it and for oversight, null without a report.
   */
  distributionReport: z
    .object({
      reportedStatus: z.enum(REPORTED_STATUSES),
      state: z.enum(['pending', 'confirmed', 'declined', 'reverted']),
      reason: z.string().nullable(),
      reportedOn: z.iso.date(),
      reportedBy: z.string(),
      decidedAt: z.string().nullable(),
      decidedBy: z.string().nullable(),
      decisionReason: z.string().nullable(),
      /**
       * The person's other application whose confirmed report keeps their status; its id and
       * number are null for a reader who does not reach that application.
       */
      statusKeptBy: z
        .object({ applicationId: z.string().nullable(), appNo: z.string().nullable() })
        .nullable(),
    })
    .nullable(),
  /** The decisions the caller may take on that report now. */
  reportDecisions: z.array(z.enum(STATUS_REPORT_DECISIONS)),
  /**
   * Whether the caller may add the identity number this application carries to the person's
   * profile, which has none: an official who sees identity numbers and may approve a correction
   * of the profile.
   */
  mayAddIdentity: z.boolean(),
  /** The form version the answers belong to, as the caller's audience sees it. */
  form: versionView,
});
/** The record as the service builds it; the form keeps the service's own version view. */
export type ApplicationView = Omit<z.infer<typeof applicationView>, 'form'> & {
  form: FormVersionView;
};

const dateTime = z.iso.datetime({ offset: true });

/** The request of a draft (contract `ApplicationCreate`). */
export const applicationCreateSchema = z.strictObject({
  clientUuid: uuid,
  clientCreatedAt: dateTime.optional(),
  projectId: uuid,
  formVersionId: uuid,
  beneficiaryId: uuid.optional(),
  /** A person picked from the name lookup: the token that lookup gave this caller for this project. */
  pickToken: z.string().min(1).max(512).optional(),
  /** The phone left the name lookup out for want of network; the office compares at the send. */
  nameLookupSkipped: z.literal(true).optional(),
  answers: z.array(z.unknown()).max(2000),
});
export type ApplicationCreate = z.infer<typeof applicationCreateSchema>;

/** The request of an edit (contract `ApplicationUpdate`). */
export const applicationUpdateSchema = z.strictObject({
  answers: z.array(z.unknown()).max(2000),
});
export type ApplicationUpdate = z.infer<typeof applicationUpdateSchema>;

/** The request of a workflow action (contract `ApplicationActionRequest`). */
export const applicationActionSchema = z.object({
  reason: z.string().max(2000).optional(),
  message: z.string().max(2000).optional(),
  comment: z.string().max(2000).optional(),
  linkBeneficiaryId: uuid.optional(),
  /** At a verification: the project's volunteer who owns the application from then on. */
  ownerVolunteerId: uuid.optional(),
  /** At an approval of work counted in units (tree planting): the units approved. */
  approvedUnits: unitsSchema.optional(),
  /** Never taken here: the zakat decision has its own step; a value sent here is refused. */
  zakatDecision: z.enum(['eligible', 'not_eligible']).optional(),
});
export type ApplicationActionBody = z.infer<typeof applicationActionSchema>;

const dateOnly = z.iso.date();

/** The filters of a project's list (contract parameters of `applications.application.list`). */
export const applicationFilterSchema = z.strictObject({
  q: z.string().max(200).optional(),
  status: z.string().max(200).optional(),
  stage: z.string().max(100).optional(),
  districtId: uuid.optional(),
  unionId: uuid.optional(),
  ownerVolunteerId: uuid.optional(),
  /** The kind of application chosen on the form, on work counted in units. */
  kind: z.string().max(64).optional(),
  /** Only the applications no volunteer holds yet. */
  withoutVolunteer: z.enum(['true']).optional(),
  flag: z.string().max(100).optional(),
  submittedFrom: dateOnly.optional(),
  submittedTo: dateOnly.optional(),
});
export type ApplicationFilter = z.infer<typeof applicationFilterSchema>;
