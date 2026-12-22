import { z } from 'zod';
import { code64 } from '../jsonb/common.js';
import { pageQueryFields } from '../paging.js';
import { DISTRIBUTION_OUTCOMES, OUTCOME_RULES, REPORTED_STATUSES } from './outcomes.js';
import type { PackageItem } from './package.js';

// The request shapes of the distribution workflow: one definition for the API, the phone's
// outbox and the screens' forms. Messages are keys of the errors catalogue.

const date = z.iso.date();
const reason = z.string().trim().min(1).max(500);
/** At most this many packages in one dispatch, receipt or remaining figure. */
const MAX_PACKAGES = 100_000;
const packages = z.int().min(0).max(MAX_PACKAGES);

/** A courier office and its address, where a volunteer collects the packages. */
export const courierAddressSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(500),
});
export type CourierAddress = z.infer<typeof courierAddressSchema>;

/**
 * A dispatch of packages to a volunteer. Without a courier address the dispatch takes the one on
 * the volunteer's profile.
 */
export const dispatchCreateSchema = z.strictObject({
  volunteerId: z.uuid(),
  quantity: packages.min(1),
  dispatchedOn: date,
  courierAddress: courierAddressSchema.optional(),
  note: z.string().trim().max(500).optional(),
});
export type DispatchCreate = z.infer<typeof dispatchCreateSchema>;

/** A receipt's fields, before they are checked against the number sent. */
export const receiptShape = z.strictObject({
  receivedQuantity: packages,
  receivedOn: date,
  plannedOn: date,
  shortfallReason: reason.optional(),
});

/**
 * The volunteer's receipt of a dispatch of `sent` packages: never more than were sent, and a
 * reason when fewer arrived, since the gap counts as lost in transit. With the dispatch's day and
 * today, the packages arrive neither before they were sent nor after today.
 */
export function receiptSchemaFor(
  sent: number,
  days: { dispatchedOn?: string; today?: string } = {},
) {
  return receiptShape.superRefine((receipt, ctx) => {
    // ISO dates compare as text
    if (days.dispatchedOn && receipt.receivedOn < days.dispatchedOn)
      ctx.addIssue({
        code: 'custom',
        path: ['receivedOn'],
        message: 'validation.received_before_dispatch',
      });
    else if (days.today && receipt.receivedOn > days.today)
      ctx.addIssue({ code: 'custom', path: ['receivedOn'], message: 'validation.date_future' });
    if (receipt.receivedQuantity > sent)
      ctx.addIssue({
        code: 'custom',
        path: ['receivedQuantity'],
        message: 'validation.received_more_than_sent',
      });
    else if (receipt.receivedQuantity < sent && !receipt.shortfallReason)
      ctx.addIssue({ code: 'custom', path: ['shortfallReason'], message: 'validation.required' });
    if (receipt.plannedOn < receipt.receivedOn)
      ctx.addIssue({
        code: 'custom',
        path: ['plannedOn'],
        message: 'validation.planned_before_receipt',
      });
  });
}
export type Receipt = z.infer<ReturnType<typeof receiptSchemaFor>>;

const rowItem = z.strictObject({ code: code64, received: z.boolean() });

/** The most photos one distribution row carries. */
export const ROW_PHOTOS_MAX = 10;

/** The ticked items of a partial row, as the row stores them. */
export const rowItemsSchema = z.array(rowItem).max(30);

const rowFields = z.strictObject({
  /** The phone's id of the row, which the server accepts once. */
  clientUuid: z.uuid(),
  applicationId: z.uuid(),
  outcome: z.enum(DISTRIBUTION_OUTCOMES),
  /** The distribution day. */
  on: date,
  reason: reason.optional(),
  laterDate: date.optional(),
  items: rowItemsSchema.optional(),
  status: z.enum(REPORTED_STATUSES).optional(),
  /** The photos the phone sends with this row, uploaded or still waiting in its queue. */
  photoCount: z.int().min(0).max(ROW_PHOTOS_MAX),
  /**
   * On work counted in units (tree planting): how many were given, or damaged, by this row. The
   * server refuses it on any other project and asks it on such a project.
   */
  units: packages.min(1).optional(),
});

/**
 * What each outcome asks of a row. The fields an outcome does not take are refused, so a row
 * cannot carry, say, items it did not tick.
 */
function checkRow(
  row: Omit<z.infer<typeof rowFields>, 'applicationId'>,
  ctx: z.RefinementCtx,
): void {
  {
    const rule = OUTCOME_RULES[row.outcome];
    const missing = (path: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message: 'validation.required' });
    const foreign = (path: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message: 'validation.unknown_parameter' });

    if (rule.reason === 'required' && !row.reason) missing('reason');
    if (rule.reason === 'none' && row.reason !== undefined) foreign('reason');

    if (rule.laterDate && !row.laterDate) missing('laterDate');
    else if (row.laterDate !== undefined && row.laterDate <= row.on)
      ctx.addIssue({ code: 'custom', path: ['laterDate'], message: 'validation.later_date_after' });
    if (!rule.laterDate && row.laterDate !== undefined) foreign('laterDate');

    if (rule.status && !row.status) missing('status');
    if (!rule.status && row.status !== undefined) foreign('status');

    if (rule.items) {
      if (!row.items?.length) missing('items');
      else if (row.items.every((i) => i.received) || !row.items.some((i) => i.received))
        ctx.addIssue({ code: 'custom', path: ['items'], message: 'validation.partial_items' });
    } else if (row.items !== undefined) foreign('items');

    // a number is given by a row that hands the whole of what is left over, or damages some
    if (row.units !== undefined && !((rule.handsOver && !rule.items) || rule.damages))
      foreign('units');

    if (rule.damages && row.photoCount < 1)
      ctx.addIssue({ code: 'custom', path: ['photoCount'], message: 'validation.damage_photo' });
  }
}

/**
 * One row of today's distribution, sent by the phone or an official. Whether the items are the
 * package's own is checked against the project with `rowItemsMatchPackage`.
 */
export const distributionRowSchema = rowFields.superRefine(checkRow);
export type DistributionRow = z.infer<typeof distributionRowSchema>;

/** A row sent for one application at its own address, which names the application. */
export const distributionRowBodySchema = rowFields
  .omit({ applicationId: true })
  .superRefine(checkRow);
export type DistributionRowBody = z.infer<typeof distributionRowBodySchema>;

/** Whether a partial row names every item of the project's package exactly once. */
export function rowItemsMatchPackage(
  items: readonly z.infer<typeof rowItem>[],
  pkg: readonly PackageItem[],
): boolean {
  const codes = items.map((i) => i.code);
  return (
    codes.length === pkg.length &&
    new Set(codes).size === codes.length &&
    pkg.every((p) => codes.includes(p.code))
  );
}

/** The pages of the days on which a session's applications were given what they got. */
export const distributionDaysQuerySchema = z
  .strictObject({
    ...pageQueryFields({ limit: 50, maxLimit: 100, maxPage: 200 }),
    /** The first and the last day of the rows, both included. */
    from: date.optional(),
    to: date.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    message: 'validation.date_range',
  });
export type DistributionDaysQuery = z.infer<typeof distributionDaysQuerySchema>;

/** The volunteer's remaining figure and what was done with it, such as returned to the office. */
export const remainderSchema = z
  .strictObject({
    quantity: packages,
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((remainder, ctx) => {
    if (remainder.quantity > 0 && !remainder.note)
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'validation.required' });
  });
export type Remainder = z.infer<typeof remainderSchema>;

/**
 * An official's decisions on a reported death or relocation: confirm it, turn it down, or set a
 * confirmed status back.
 */
export const STATUS_REPORT_DECISIONS = ['confirm', 'decline', 'revert'] as const;
export type StatusReportDecision = (typeof STATUS_REPORT_DECISIONS)[number];

/** Every decision on a report carries its reason. */
export const statusReportBodySchema = z.strictObject({ reason });
export type StatusReportBody = z.infer<typeof statusReportBodySchema>;
