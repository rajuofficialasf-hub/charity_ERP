import {
  DONOR_FIELDS,
  DONOR_IMPORT_KINDS,
  type DonorImportColumns,
  donorImportColumnsSchema,
  type DonorImportConfirm,
  donorImportConfirmSchema,
  type DonorImportKind,
  donorImportKindSchema,
  ROW_REFUSALS,
} from '@css/shared/qurbani';
import { Router } from 'express';
import { z } from 'zod';
import { sensitive } from '../access/field-mask.js';
import { principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { sheetBody } from '../files/sheet-body.js';
import { ok } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';

const uuid = z.uuid();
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
const previewView = z.object({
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

const resultView = z.object({
  id: uuid,
  projectId: uuid,
  taken: z.number().int(),
  takenAsNew: z.number().int(),
  already: z.number().int(),
  probablySkipped: z.number().int(),
  refused: z.number().int(),
  donorIds: z.array(uuid),
});

const uploadQuery = z.object({
  kind: donorImportKindSchema,
  fileName: z.string().trim().min(1).max(200),
});
type UploadQuery = { kind: DonorImportKind; fileName: string };

/**
 * The donors of a Qurbani session (openapi tag qurbani): the import of the website's SSL sheet and
 * of the cash form's export, previewed row by row and confirmed. An import of a session outside the
 * caller's reach answers 404.
 */
export function qurbaniRouter(
  deps: RouteDeps,
  c: Pick<Container, 'donorImports' | 'idempotency'>,
): Router {
  const router = Router();
  const importing = {
    tag: 'qurbani',
    permission: 'donor.import',
    scope: 'project' as const,
    sensitiveFields: ['donor.data'],
  };
  const viewer = (req: Parameters<typeof principalOf>[0]) => ({
    principal: principalOf(req),
    scope: scopeOf(req),
  });

  defineRoute<unknown, UploadQuery, { projectId: string }>(router, deps, {
    ...importing,
    method: 'post',
    path: '/projects/:projectId/donor-imports',
    status: 201,
    operationId: 'qurbani.donorImport.create',
    summary:
      "Upload a donor sheet (the website's SSL sheet or the cash form's export) and read what each row would bring; nothing is saved as a donor",
    audit: 'donor.import_uploaded',
    idempotency: 'none',
    rateLimit: 'upload',
    params: { projectId: uuid },
    query: uploadQuery,
    before: [sheetBody],
    responses: {
      201: previewView,
      400: null,
      401: null,
      403: null,
      404: null,
      409: null,
      413: null,
      415: null,
      422: null,
      429: null,
    },
    handler: async ({ params, query, req }) =>
      ok(
        await c.donorImports.upload(
          viewer(req),
          params.projectId,
          query.kind,
          query.fileName,
          req.body,
          req.get('content-type'),
        ),
      ),
  });

  defineRoute<DonorImportColumns, unknown, { importId: string }>(router, deps, {
    ...importing,
    method: 'put',
    path: '/donor-imports/:importId/columns',
    operationId: 'qurbani.donorImport.columns',
    summary:
      'Choose which column holds a field the import did not find by its name, and read the preview again',
    audit: 'donor.import_columns_chosen',
    idempotency: 'none',
    rateLimit: 'default',
    params: { importId: uuid },
    body: donorImportColumnsSchema,
    responses: {
      200: previewView,
      401: null,
      403: null,
      404: null,
      409: null,
      410: null,
      422: null,
    },
    handler: async ({ body, params, req }) =>
      ok(await c.donorImports.chooseColumns(viewer(req), params.importId, body.columns)),
  });

  defineRoute<DonorImportConfirm, unknown, { importId: string }>(router, deps, {
    ...importing,
    method: 'post',
    path: '/donor-imports/:importId/confirm',
    operationId: 'qurbani.donorImport.confirm',
    summary:
      'Save the donors of a preview: every row taken, and the rows probably already in that are marked as new donors',
    audit: 'donor.imported',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    rateLimit: 'default',
    params: { importId: uuid },
    body: donorImportConfirmSchema,
    responses: {
      200: resultView,
      401: null,
      403: null,
      404: null,
      409: null,
      410: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const made = await c.donorImports.confirm(
        viewer(req),
        params.importId,
        req.get('idempotency-key'),
        body,
      );
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.result);
    },
  });

  return router;
}
