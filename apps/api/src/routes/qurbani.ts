import {
  type AnimalAllocation,
  animalAllocationSchema,
  animalDeallocateSchema,
  type AnimalsQuery,
  animalsQuerySchema,
  type DonorCreate,
  donorCancelSchema,
  donorCreateSchema,
  type DonorImportColumns,
  donorImportColumnsSchema,
  type DonorImportConfirm,
  donorImportConfirmSchema,
  type DonorImportKind,
  donorImportKindSchema,
  type DonorMessageSend,
  donorMessageSendSchema,
  type DonorPhotoNote,
  donorPhotoNoteSchema,
  type DonorShares,
  donorSharesSchema,
  type DonorsQuery,
  donorsQuerySchema,
} from '@css/shared/qurbani';
import { Router } from 'express';
import { z } from 'zod';
import { principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { sheetBody } from '../files/sheet-body.js';
import { numberedPage, ok } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import {
  allocationView,
  donorMessageResendView,
  donorMessagesView,
  animalPhotosView,
  animalView,
  ownAnimalView,
  donorView,
  placementView,
  previewView,
  resultView,
  uuid,
} from './qurbani-schema.js';

const uploadQuery = z.object({
  kind: donorImportKindSchema,
  fileName: z.string().trim().min(1).max(200),
});
type UploadQuery = { kind: DonorImportKind; fileName: string };

/**
 * The donors of a Qurbani session (openapi tag qurbani): the import of the website's SSL sheet and
 * of the cash form's export, previewed row by row and confirmed; the donor list, a donor by hand,
 * a count changed and a donor cancelled; the placement of the donors' shares in animals and the
 * animal list; the animals given to a volunteer and the cancel of that. A session, a donor, an
 * animal or a volunteer outside the caller's reach answers 404.
 */
export function qurbaniRouter(
  deps: RouteDeps,
  c: Pick<
    Container,
    | 'allocation'
    | 'animals'
    | 'donorImports'
    | 'donorMessages'
    | 'animalPhotos'
    | 'donors'
    | 'idempotency'
    | 'placement'
  >,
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

  const writing = {
    tag: 'qurbani',
    permission: 'donor.manage',
    scope: 'project' as const,
    sensitiveFields: ['donor.data'],
    idempotency: 'none' as const,
    rateLimit: 'default' as const,
  };

  defineRoute<unknown, DonorsQuery, { projectId: string }>(router, deps, {
    tag: 'qurbani',
    method: 'get',
    path: '/projects/:projectId/donors',
    operationId: 'qurbani.donors.list',
    summary:
      'The donors of a Qurbani session from both sheets and the hand entry, newest first, by a search of name, mobile or transaction id and by source, approval, placement, cancel and message state; by page number',
    permission: 'donor.view',
    scope: 'project',
    sensitiveFields: ['donor.data'],
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'list',
    params: { projectId: uuid },
    query: donorsQuerySchema,
    responses: {
      200: z.array(donorView),
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
      429: null,
      503: null,
    },
    handler: async ({ params, query, req }) =>
      numberedPage(await c.donors.list(viewer(req), params.projectId, query), query.limit),
  });

  defineRoute<DonorCreate, unknown, { projectId: string }>(router, deps, {
    ...writing,
    method: 'post',
    path: '/projects/:projectId/donors',
    status: 201,
    operationId: 'qurbani.donors.create',
    summary: "A donor entered on the system's own form; the official who writes it is the approver",
    audit: 'donor.created',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: donorCreateSchema,
    responses: {
      200: donorView,
      201: donorView,
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ body, params, req, res }) => {
      const made = await c.donors.create(
        viewer(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (made.replay) c.idempotency.markReplay(res);
      return ok(made.result);
    },
  });

  defineRoute<DonorShares, unknown, { donorId: string }>(router, deps, {
    ...writing,
    method: 'patch',
    path: '/donors/:donorId/shares',
    operationId: 'qurbani.donors.shares',
    summary: "Change a donor's cow shares and goats while they are not yet placed in animals",
    audit: 'donor.shares_changed',
    headers: [{ name: 'If-Match', required: true }],
    params: { donorId: uuid },
    body: donorSharesSchema,
    responses: { 200: donorView, 401: null, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.donors.changeShares(viewer(req), params.donorId, req.get('if-match'), body)),
  });

  defineRoute<{ reason: string }, unknown, { donorId: string }>(router, deps, {
    ...writing,
    method: 'post',
    path: '/donors/:donorId/cancel',
    operationId: 'qurbani.donors.cancel',
    summary:
      "Cancel a donor with a reason: their shares leave the animals and the donor stays, marked; refused once their animals' donors were told",
    audit: 'donor.cancelled',
    params: { donorId: uuid },
    body: donorCancelSchema,
    responses: { 200: donorView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.donors.cancel(viewer(req), params.donorId, body.reason)),
  });

  defineRoute<Record<string, never>, unknown, { projectId: string }>(router, deps, {
    ...writing,
    method: 'post',
    path: '/projects/:projectId/animal-placement',
    operationId: 'qurbani.animals.place',
    summary:
      "Place the shares of every approved donor not yet placed in animals: a donor's cow shares stay in one cow, and later donors fill the cows whose donors were not yet told",
    audit: 'animal.placement',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: z.strictObject({}),
    responses: { 200: placementView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, req, res }) => {
      const done = await c.placement.place(
        viewer(req),
        params.projectId,
        req.get('idempotency-key'),
      );
      if (done.replay) c.idempotency.markReplay(res);
      return ok(done.result);
    },
  });

  const animalsReading = {
    tag: 'qurbani',
    permission: 'animal.allocate',
    scope: 'project' as const,
    sensitiveFields: ['donor.data'],
    audit: 'none' as const,
    idempotency: 'none' as const,
  };

  defineRoute<unknown, AnimalsQuery, { projectId: string }>(router, deps, {
    ...animalsReading,
    method: 'get',
    path: '/projects/:projectId/animals',
    operationId: 'qurbani.animals.list',
    summary:
      'The animals of a Qurbani session with their shares by donor, free shares, volunteer, spot and step, by kind, step, allocation, volunteer, spot and fullness; by page number',
    rateLimit: 'list',
    params: { projectId: uuid },
    query: animalsQuerySchema,
    responses: {
      200: z.array(animalView),
      401: null,
      403: null,
      404: null,
      409: null,
      422: null,
      429: null,
      503: null,
    },
    handler: async ({ params, query, req }) =>
      numberedPage(await c.animals.list(viewer(req), params.projectId, query), query.limit),
  });

  defineRoute<unknown, unknown, { animalId: string }>(router, deps, {
    ...animalsReading,
    method: 'get',
    path: '/animals/:animalId',
    operationId: 'qurbani.animals.get',
    summary: 'One animal of a Qurbani session with its shares by donor, volunteer, spot and step',
    rateLimit: 'default',
    params: { animalId: uuid },
    responses: { 200: animalView, 401: null, 403: null, 404: null, 409: null, 503: null },
    handler: async ({ params, req }) => ok(await c.animals.get(viewer(req), params.animalId)),
  });

  defineRoute<AnimalAllocation, unknown, { projectId: string; userId: string }>(router, deps, {
    tag: 'qurbani',
    permission: 'animal.allocate',
    scope: 'project',
    sensitiveFields: ['donor.data'],
    method: 'put',
    path: '/projects/:projectId/volunteers/:userId/animals',
    operationId: 'qurbani.allocation.give',
    summary:
      'Give animals of a Qurbani session to a volunteer who takes part in it, with the spot of the Qurbani; a cow with free shares comes back with a warning',
    audit: 'animal.allocate',
    idempotency: 'none',
    rateLimit: 'default',
    params: { projectId: uuid, userId: uuid },
    body: animalAllocationSchema,
    responses: { 200: allocationView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.allocation.give(viewer(req), params.projectId, params.userId, body)),
  });

  defineRoute<unknown, unknown, { projectId: string; userId: string }>(router, deps, {
    ...animalsReading,
    method: 'get',
    path: '/projects/:projectId/volunteers/:userId/animals',
    operationId: 'qurbani.allocation.ofVolunteer',
    summary: "The animals one volunteer holds on a Qurbani session, for the volunteer's profile",
    rateLimit: 'default',
    params: { projectId: uuid, userId: uuid },
    responses: { 200: z.array(animalView), 401: null, 403: null, 404: null, 409: null, 503: null },
    handler: async ({ params, req }) =>
      ok(await c.allocation.ofVolunteer(viewer(req), params.projectId, params.userId)),
  });

  defineRoute<{ reason: string }, unknown, { animalId: string }>(router, deps, {
    tag: 'qurbani',
    permission: 'animal.deallocate',
    scope: 'project',
    sensitiveFields: ['donor.data'],
    method: 'post',
    path: '/animals/:animalId/deallocate',
    operationId: 'qurbani.allocation.cancel',
    summary:
      "Cancel an animal's allocation with a reason, until its photos went to its donors; a notified animal waits for its message again without its earlier photos",
    audit: 'animal.deallocate',
    idempotency: 'none',
    rateLimit: 'default',
    params: { animalId: uuid },
    body: animalDeallocateSchema,
    responses: { 200: animalView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.allocation.deallocate(viewer(req), params.animalId, body.reason)),
  });

  defineRoute<unknown, unknown, { animalId: string }>(router, deps, {
    ...animalsReading,
    method: 'get',
    path: '/animals/:animalId/photos',
    operationId: 'qurbani.animalPhotos.list',
    summary:
      "An animal's three photos (animal, meat, packet) as the office checks them before the photo email, with the kinds still missing and whether they went",
    rateLimit: 'default',
    params: { animalId: uuid },
    responses: { 200: animalPhotosView, 401: null, 403: null, 404: null, 409: null },
    handler: async ({ params, req }) => ok(await c.animalPhotos.list(viewer(req), params.animalId)),
  });

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    tag: 'qurbani',
    permission: 'animal.photo.upload',
    scope: 'self',
    method: 'get',
    path: '/me/projects/:projectId/animals',
    operationId: 'qurbani.allocation.own',
    summary:
      "The caller's own animals on a Qurbani session they take part in, with the spot and the photos still missing; never a donor",
    audit: 'none',
    idempotency: 'none',
    rateLimit: 'default',
    params: { projectId: uuid },
    responses: { 200: z.array(ownAnimalView), 401: null, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.allocation.own(principalOf(req), params.projectId)),
  });

  const messaging = {
    tag: 'qurbani',
    permission: 'donor.message.send',
    scope: 'project' as const,
    rateLimit: 'default' as const,
  };

  defineRoute<DonorPhotoNote, unknown, { donorId: string }>(router, deps, {
    ...messaging,
    method: 'put',
    path: '/donors/:donorId/photo-note',
    operationId: 'qurbani.donors.photoNote',
    summary:
      "Write or change why the photos of a donor's animals could not reach them; the close of the session counts the donor once it is written",
    audit: 'donor.photo_note_written',
    sensitiveFields: ['donor.data'],
    idempotency: 'none',
    headers: [{ name: 'If-Match', required: true }],
    params: { donorId: uuid },
    body: donorPhotoNoteSchema,
    responses: { 200: donorView, 401: null, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ body, params, req }) =>
      ok(await c.donors.writePhotoNote(viewer(req), params.donorId, req.get('if-match'), body)),
  });

  defineRoute<DonorMessageSend, unknown, { projectId: string }>(router, deps, {
    ...messaging,
    method: 'post',
    path: '/projects/:projectId/donor-messages',
    operationId: 'qurbani.donorMessages.send',
    summary:
      "Tell the donors of the chosen animals: the pre-notification by email and SMS (the animal's number, the donor's part, the spot, the volunteer's name and the department's contact), or after the Qurbani the email with the animal's three photos attached, once all three are in and cleared by the scan",
    audit: 'donor.message.send',
    idempotency: 'header',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: donorMessageSendSchema,
    responses: { 200: donorMessagesView, 401: null, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ body, params, req, res }) => {
      const done = await c.donorMessages.send(
        viewer(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (done.replay) c.idempotency.markReplay(res);
      return ok(done.result);
    },
  });

  defineRoute<Record<string, never>, unknown, { messageId: string }>(router, deps, {
    ...messaging,
    method: 'post',
    path: '/donor-messages/:messageId/resend',
    operationId: 'qurbani.donorMessages.resend',
    summary: 'Send a donor message that failed again, with the same text and address',
    audit: 'donor.message.resend',
    idempotency: 'none',
    params: { messageId: uuid },
    body: z.strictObject({}),
    responses: { 200: donorMessageResendView, 401: null, 403: null, 404: null, 409: null },
    handler: async ({ params, req }) =>
      ok(await c.donorMessages.resend(viewer(req), params.messageId)),
  });

  return router;
}
