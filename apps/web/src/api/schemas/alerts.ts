import { ALERT_KINDS, ALERT_SEVERITIES, ALERT_STATUSES } from '@css/shared/projects';
import { z } from 'zod';
import { bilingual, dateTime } from './common';

const figure = z.number().optional();

/**
 * A monitoring alert as its reader meets it (`GET /projects/{id}/alerts`, `GET /alerts`): what it
 * is about, where, what it found in numbers, since when, and how it was closed. `mayClose` says
 * the reader may close it by hand now; `version` goes back with that close.
 */
export const alertSchema = z.object({
  id: z.uuid(),
  kind: z.enum(ALERT_KINDS),
  severity: z.enum(ALERT_SEVERITIES),
  status: z.enum(ALERT_STATUSES),
  project: z.object({ id: z.uuid(), code: z.string(), year: z.number().int(), name: bilingual }),
  area: z.object({ id: z.uuid(), level: z.string(), name: bilingual }).nullable(),
  volunteer: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  figures: z.object({ count: figure, days: figure, difference: figure, percent: figure }),
  /** The people of repeated attempts, for a reader who may open their profiles. */
  people: z
    .array(z.object({ beneficiaryId: z.uuid(), benNo: z.string(), name: z.string() }))
    .nullable(),
  /** The photo of damaged goods: its row, whether it came, and whether this reader may add it. */
  photos: z.object({ activityId: z.uuid(), in: z.boolean(), mayAdd: z.boolean() }).nullable(),
  raisedAt: dateTime,
  updatedAt: dateTime,
  resolvedAt: dateTime.nullable(),
  resolvedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  resolutionNote: z.string().nullable(),
  byHand: z.boolean(),
  mayClose: z.boolean(),
  version: z.string(),
});
export type Alert = z.infer<typeof alertSchema>;

/** A page of alerts, read with its envelope for the number of alerts in all. */
export const alertPageSchema = z.object({
  data: z.array(alertSchema),
  meta: z.object({ total: z.number().int() }),
});
export type AlertPage = z.infer<typeof alertPageSchema>;
