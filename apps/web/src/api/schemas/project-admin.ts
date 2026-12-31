import { COMPONENT_KEYS } from '@css/shared';
import { PROJECT_STATUSES } from '@css/shared/projects';
import { z } from 'zod';
import { bilingual, date, dateTime, versionedOf } from './common';

/** A project as an official sees it (`GET /projects`, `GET /projects/{id}`). */
export const projectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  year: z.number().int(),
  name: bilingual,
  status: z.enum(PROJECT_STATUSES),
  /** The key of the workflow template the project was made from; a template added since included. */
  workflowKey: z.string(),
  /** The name of that template (officials only). */
  workflowTitle: bilingual.optional(),
  applyFrom: date.nullable(),
  applyTo: date.nullable(),
  perVolunteerLimit: z.number().int().nullable(),
  dawahEnabled: z.boolean(),
  programId: z.uuid().optional(),
  /** The project series this session belongs to (officials only). */
  seriesId: z.uuid().optional(),
  /** The months the session runs, `yyyy-mm`, and its label read from them ("2026", "2026-27"). */
  periodFrom: z.string(),
  periodTo: z.string(),
  sessionLabel: z.string(),
  description: z.string().nullable().optional(),
  /** Whether the session keeps an issue log, so its page shows the tab (officials only). */
  issueLog: z.boolean().optional(),
  /** The components switched on, which decide the parts of the session its pages show (officials only). */
  components: z.array(z.string()).optional(),
  costPerBeneficiary: z.string().nullable().optional(),
  targetBeneficiaries: z.number().int().nullable().optional(),
  budgetPlanned: z.string().nullable().optional(),
  activatedAt: dateTime.nullable().optional(),
  closedAt: dateTime.nullable().optional(),
  /** The reason the close started with, on the read of a closing project for its closers. */
  closingReason: z.string().nullable().optional(),
  /** On an official's read of one project: whether a per-volunteer limit is asked, as its template version says. */
  limitRequired: z.boolean().optional(),
});
export type Project = z.infer<typeof projectSchema>;

/** A workflow a project may be made from (`GET /workflows`), at its newest version. */
export const workflowSchema = z.object({
  key: z.string(),
  version: z.number().int(),
  title: bilingual,
  projects: z.array(z.string()),
  components: z.array(z.enum(COMPONENT_KEYS)),
  /** Whether its applications count against a per-volunteer limit. */
  limitRequired: z.boolean(),
});
export type Workflow = z.infer<typeof workflowSchema>;

/** A page of the project list with its cursors and its total. */
export const projectPageSchema = z.object({
  data: z.array(projectSchema),
  meta: z.object({
    nextCursor: z.string().nullable(),
    prevCursor: z.string().nullable(),
    total: z.number().int().optional(),
  }),
});
export type ProjectPage = z.infer<typeof projectPageSchema>;

/** The project with its version, for the If-Match of a write. */
export const projectRecordSchema = versionedOf(projectSchema);
export type ProjectRecord = z.infer<typeof projectRecordSchema>;
