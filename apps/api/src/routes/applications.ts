import {
  APPLICATION_ACTIONS,
  type ApplicationAction,
  type ApplicationVolunteersBody,
  applicationVolunteersSchema,
  type ZakatDecisionBody,
  zakatDecisionSchema,
  type VisitRecord,
  visitRecordSchema,
  type RevisitRequest,
  revisitRequestSchema,
  type DaeeAssignBody,
  daeeAssignSchema,
  type ExamResultRequest,
  examResultRequestSchema,
  type EvidenceReturn,
  type PlacardRecord,
  evidenceReturnSchema,
  placardRecordSchema,
} from '@css/shared';
import { type Response, Router } from 'express';
import { z } from 'zod';
import {
  type ApplicationActionBody,
  applicationActionSchema,
  type ApplicationCreate,
  applicationCreateSchema,
  type ApplicationFilter,
  applicationFilterSchema,
  applicationSummary,
  type ApplicationUpdate,
  applicationUpdateSchema,
  applicationView,
} from '../applications/view.js';
import { activityView } from '../applications/activities.js';
import { type BulkReview, bulkResponse, bulkReviewSchema } from '../applications/bulk.js';
import { fieldChangeView, timelineEntry } from '../applications/history.js';
import type { ApplicationRead } from '../applications/service.js';
import { type AuthedRequest, principalOf, scopeOf } from '../auth/principal.js';
import type { Container } from '../container.js';
import { etagOf } from '../core/etag.js';
import {
  type PageNumberQuery,
  type PageQuery,
  pageNumberQuery,
  pageQuery,
} from '../core/pagination.js';
import { ok, page } from '../http/send.js';
import { defineRoute, type RouteDeps } from '../openapi/define-route.js';
import type { Replayable } from '../services/uploads.js';
import { versionView } from './forms.js';
import {
  nextQuerySchema,
  nextWaitlistedSchema,
  type PullNext,
  pullNextSchema,
} from '../applications/waitlist.js';
import {
  type TransferRequest,
  transferCandidate,
  transferResult,
  transferSchema,
} from '../applications/transfers.js';
import { unlockView } from '../applications/unlocks.js';
import { applicationVisitSchema } from '../applications/visits.js';
import { type NotInstalledBody, notInstalledSchema } from '@css/shared/expenses';
import { applicationEvidenceSchema } from '../applications/evidence.js';
import { daeeCandidateSchema } from '../applications/daee.js';
import { applicationExamResultSchema } from '../applications/exams.js';
import {
  type UnlockCancel,
  unlockCancelSchema,
  type UnlockDecisionRequest,
  unlockDecisionSchema,
  type UnlockOpen,
  unlockOpenSchema,
  type UnlockValue,
  unlockValueSchema,
} from '@css/shared/forms';
import { type ReviewCheckAnswerBody, reviewCheckAnswerSchema } from '@css/shared/projects';

const uuid = z.uuid();
const code64 = z.string().regex(/^[a-z0-9_]{1,64}$/);
const ifMatch = [{ name: 'If-Match', required: true }];
const listQuery = pageQuery.extend(pageNumberQuery.shape).extend(applicationFilterSchema.shape);
const ACTIONS = Object.keys(APPLICATION_ACTIONS) as [ApplicationAction, ...ApplicationAction[]];

const viewerOf = (req: AuthedRequest) => ({
  principal: principalOf(req),
  scope: scopeOf(req),
  fieldClasses: req.fieldClasses ?? new Set<string>(),
});

/**
 * The applications of a project (openapi tag applications): the list within the caller's scope,
 * the draft with the person resolved on the server, the read with the actions the caller may
 * take, the edit by state and the workflow actions through the engine.
 */
export function applicationsRouter(
  deps: RouteDeps,
  c: Pick<
    Container,
    | 'applications'
    | 'applicationVolunteers'
    | 'bulkReview'
    | 'daee'
    | 'evidence'
    | 'exams'
    | 'idempotency'
    | 'notInstalled'
    | 'transfers'
    | 'unlocks'
    | 'visits'
    | 'waitlist'
  >,
): Router {
  const router = Router();
  const op = { tag: 'applications', idempotency: 'none' as const, rateLimit: 'default' as const };
  /** The version the next write carries back in If-Match. */
  const withEtag = (result: ApplicationRead, res: Response) => {
    const etag = etagOf(result.updatedAt);
    res.setHeader('ETag', etag);
    return ok(result.application, { etag });
  };
  /** Answers 200 with `Idempotent-Replay` when the request repeated an earlier one. */
  const answer = <T>(res: Response, result: Replayable<T>): T => {
    if (result.replay) c.idempotency.markReplay(res);
    return result.value;
  };

  defineRoute<unknown, ApplicationFilter & PageQuery & PageNumberQuery, { projectId: string }>(
    router,
    deps,
    {
      ...op,
      method: 'get',
      path: '/projects/:projectId/applications',
      operationId: 'applications.application.list',
      summary:
        'Applications of a project within scope; review queue sorted by score when sort=-score',
      permission: 'application.view',
      scope: 'application',
      audit: 'none',
      sensitiveFields: ['application.official_section'],
      params: { projectId: uuid },
      query: listQuery,
      responses: { 200: z.array(applicationSummary), 400: null, 404: null },
      handler: async ({ params, query, req }) => {
        const { rows, meta } = await c.applications.list(viewerOf(req), params.projectId, query);
        return page(rows, meta);
      },
    },
  );

  defineRoute<unknown, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/application-form',
    operationId: 'applications.applicationForm.get',
    summary:
      "The project's published application form as the caller's audience sees it, for the new application screen",
    permission: 'application.create',
    scope: 'project',
    audit: 'none',
    sensitiveFields: ['application.official_section'],
    params: { projectId: uuid },
    responses: { 200: versionView, 404: null, 422: null },
    handler: async ({ params, req }) =>
      ok(await c.applications.applicationForm(viewerOf(req), params.projectId)),
  });

  defineRoute<unknown, ApplicationFilter & PageQuery & PageNumberQuery>(router, deps, {
    ...op,
    method: 'get',
    path: '/me/applications',
    operationId: 'applications.mine.list',
    summary: "The caller's own applications across their projects, newest first",
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    sensitiveFields: ['application.official_section'],
    query: listQuery,
    responses: { 200: z.array(applicationSummary), 400: null },
    handler: async ({ query, req }) => {
      const { rows, meta } = await c.applications.listMine(viewerOf(req), query);
      return page(rows, meta);
    },
  });

  defineRoute<ApplicationCreate, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/applications',
    status: 201,
    operationId: 'applications.application.create',
    summary:
      'Create a draft application (same endpoint online and offline; clientUuid is the idempotency key)',
    permission: 'application.create',
    scope: 'project',
    audit: 'application.create',
    idempotency: 'clientUuid',
    holdAccess: true,
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    params: { projectId: uuid },
    body: applicationCreateSchema,
    responses: { 200: applicationView, 201: applicationView, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req, res }) =>
      withEtag(
        answer(res, await c.applications.create(viewerOf(req), params.projectId, body)),
        res,
      ),
  });

  defineRoute<unknown, unknown, { appNo: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/application-numbers/:appNo',
    operationId: 'applications.application.getByNumber',
    summary: 'Get an application by its human number',
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    params: { appNo: z.string().regex(/^[A-Z]{2,8}-[0-9]{4}-[0-9]{5}$/) },
    responses: { 200: applicationView, 404: null },
    handler: async ({ params, req, res }) =>
      withEtag(await c.applications.getByNumber(viewerOf(req), params.appNo), res),
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/applications/:applicationId',
    operationId: 'applications.application.get',
    summary: 'Get an application with answers, warnings and the actions the caller may perform',
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    params: { applicationId: uuid },
    responses: { 200: applicationView, 404: null },
    handler: async ({ params, req, res }) =>
      withEtag(await c.applications.get(viewerOf(req), params.applicationId), res),
  });

  defineRoute<ApplicationUpdate, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'patch',
    path: '/applications/:applicationId',
    operationId: 'applications.application.update',
    summary:
      'Edit answers; the permission depends on the state (draft - application.edit_draft, submitted - application.edit_pending, under_review - application.review), per WORKFLOW_ENGINE section 3',
    permission: 'workflow',
    scope: 'application',
    audit: 'application.update',
    workflow: { scope: 'application', action: 'edit' },
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    headers: ifMatch,
    params: { applicationId: uuid },
    body: applicationUpdateSchema,
    responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ params, body, req, res }) =>
      withEtag(
        await c.applications.update(viewerOf(req), params.applicationId, body, req.get('if-match')),
        res,
      ),
  });

  defineRoute<ReviewCheckAnswerBody, unknown, { applicationId: string; itemCode: string }>(
    router,
    deps,
    {
      ...op,
      method: 'put',
      path: '/applications/:applicationId/review-checks/:itemCode',
      operationId: 'applications.reviewCheck.answer',
      summary:
        "Answer one item of the project's review checklist, ok or a problem with a comment; the first answer of a submitted application starts its review, and a later answer replaces the item's",
      permission: 'application.review',
      scope: 'application',
      audit: 'application.review_check',
      sensitiveFields: [
        'application.official_section',
        'beneficiary.nid',
        'beneficiary.contact',
        'beneficiary.profile_detail',
        'beneficiary.application_history',
      ],
      headers: ifMatch,
      params: { applicationId: uuid, itemCode: code64 },
      body: reviewCheckAnswerSchema,
      responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
      handler: async ({ params, body, req, res }) =>
        withEtag(
          await c.applications.answerReviewCheck(
            viewerOf(req),
            params.applicationId,
            params.itemCode,
            body,
            req.get('if-match'),
          ),
          res,
        ),
    },
  );

  defineRoute<ZakatDecisionBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/applications/:applicationId/zakat-decision',
    operationId: 'applications.zakatDecision.put',
    summary:
      "The approving alem's zakat decision on an application, eligible or not with an optional comment; the application keeps the nisab in force at that moment, and a later decision before the approval replaces the earlier one",
    permission: 'zakat.decide',
    scope: 'application',
    audit: 'application.zakat_decided',
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    headers: ifMatch,
    params: { applicationId: uuid },
    body: zakatDecisionSchema,
    responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ params, body, req, res }) =>
      withEtag(
        await c.applications.decideZakat(
          viewerOf(req),
          params.applicationId,
          body,
          req.get('if-match'),
        ),
        res,
      ),
  });

  defineRoute<VisitRecord, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/visits',
    status: 201,
    operationId: 'applications.visit.create',
    summary:
      "A field visit of an application before its approval: what the visitor found and their recommendation (approve, reject or visit again); the photos follow as uploads to the visit's activity; clientUuid makes a resent visit the same visit",
    permission: 'site_verification.record',
    scope: 'application',
    audit: 'application.visit_recorded',
    idempotency: 'clientUuid',
    params: { applicationId: uuid },
    body: visitRecordSchema,
    responses: {
      200: applicationVisitSchema,
      201: applicationVisitSchema,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ params, body, req, res }) =>
      answer(res, await c.visits.record(principalOf(req), params.applicationId, body)),
  });

  defineRoute<RevisitRequest, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/revisit-request',
    operationId: 'applications.revisitRequest.create',
    summary:
      'The office asks for another visit of a tree planting application before deciding it, with a comment; its volunteer is told, and no approval passes until a visit is recorded after the request',
    permission: 'application.approve',
    scope: 'application',
    audit: 'application.revisit_requested',
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    headers: ifMatch,
    params: { applicationId: uuid },
    body: revisitRequestSchema,
    responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      await c.visits.requestRevisit(
        principalOf(req),
        params.applicationId,
        body,
        req.get('if-match'),
      );
      return withEtag(await c.applications.get(viewerOf(req), params.applicationId), res);
    },
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/applications/:applicationId/evidence',
    operationId: 'applications.evidence.get',
    summary:
      'The purchase evidence of a self-reliance application: the support paid, the placard with its photos, the vouchers with theirs, the difference to the payment, whether it is verified and locked, and what the caller may do',
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    params: { applicationId: uuid },
    responses: { 200: applicationEvidenceSchema, 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.evidence.read(principalOf(req), params.applicationId)),
  });

  defineRoute<PlacardRecord, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/evidence/placard',
    status: 201,
    operationId: 'applications.evidence.placard',
    summary:
      "The placard of a paid self-reliance application's purchase, once; its photo of the beneficiary with the materials follows as an upload to the purchase's activity; clientUuid makes a resent placard the same one",
    permission: 'voucher.submit',
    scope: 'application',
    audit: 'evidence.placard_recorded',
    idempotency: 'clientUuid',
    params: { applicationId: uuid },
    body: placardRecordSchema,
    responses: {
      200: applicationEvidenceSchema,
      201: applicationEvidenceSchema,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ params, body, req, res }) =>
      answer(res, await c.evidence.placard(principalOf(req), params.applicationId, body)),
  });

  const evidenceItem = {
    ...op,
    method: 'post',
    permission: 'voucher.verify',
    scope: 'application',
    headers: ifMatch,
    params: { applicationId: uuid, itemId: uuid },
  } as const;

  defineRoute<unknown, unknown, { applicationId: string; itemId: string }>(router, deps, {
    ...evidenceItem,
    path: '/applications/:applicationId/evidence/:itemId/verify',
    operationId: 'applications.evidence.item.verify',
    summary:
      'Verifies the placard (by its activity) or one voucher of a self-reliance purchase, never by one who sent or photographed it, and locks it with its photos; a verified voucher is booked as verified',
    audit: 'evidence.item_verified',
    body: z.strictObject({}),
    responses: { 200: applicationEvidenceSchema, 403: null, 404: null, 409: null, 412: null },
    handler: async ({ params, req }) =>
      ok(
        await c.evidence.verifyItem(
          principalOf(req),
          params.applicationId,
          params.itemId,
          req.get('if-match'),
        ),
      ),
  });

  defineRoute<EvidenceReturn, unknown, { applicationId: string; itemId: string }>(router, deps, {
    ...evidenceItem,
    path: '/applications/:applicationId/evidence/:itemId/return',
    operationId: 'applications.evidence.item.return',
    summary:
      'Sends the placard or one voucher of a self-reliance purchase back to who sent it, with the reason; it stays as it was, counts no more, and is sent again as a new one',
    audit: 'evidence.item_returned',
    body: evidenceReturnSchema,
    responses: {
      200: applicationEvidenceSchema,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ params, body, req }) =>
      ok(
        await c.evidence.returnItem(
          principalOf(req),
          params.applicationId,
          params.itemId,
          body,
          req.get('if-match'),
        ),
      ),
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/evidence/complete',
    operationId: 'applications.evidence.complete',
    summary:
      'Completes the purchase evidence of a self-reliance application once its placard and every voucher not sent back are verified, never by one who sent any of it: books the support paid as spent and completes the application',
    permission: 'voucher.verify',
    scope: 'application',
    audit: 'evidence.completed',
    headers: ifMatch,
    params: { applicationId: uuid },
    body: z.strictObject({}),
    responses: { 200: applicationEvidenceSchema, 403: null, 404: null, 409: null, 412: null },
    handler: async ({ params, req }) =>
      ok(await c.evidence.complete(principalOf(req), params.applicationId, req.get('if-match'))),
  });

  defineRoute<NotInstalledBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/evidence/not-installed',
    operationId: 'applications.evidence.notInstalled',
    summary:
      'Closes a tube well whose work stopped as not installed, with a reason, by whoever gives the final approval, once no voucher waits for a decision: its verified vouchers are booked as spent and the rest of its advances as to return',
    permission: 'application.approve',
    scope: 'application',
    audit: 'tube_well.not_installed',
    headers: ifMatch,
    params: { applicationId: uuid },
    body: notInstalledSchema,
    responses: {
      200: applicationEvidenceSchema,
      403: null,
      404: null,
      409: null,
      412: null,
      422: null,
    },
    handler: async ({ params, body, req }) =>
      ok(
        await c.notInstalled.close(
          principalOf(req),
          params.applicationId,
          req.get('if-match'),
          body,
        ),
      ),
  });

  defineRoute<DaeeAssignBody, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/applications/:applicationId/daee',
    operationId: 'applications.daee.put',
    summary:
      "Gives an approved application's family its Local daee, a daee volunteer of the project in the application's region; a female beneficiary takes only a female daee. The first daee starts the dawah classes, a later one takes the place of the earlier",
    permission: 'daee.assign',
    scope: 'application',
    audit: 'application.daee_assigned',
    sensitiveFields: [
      'application.official_section',
      'beneficiary.nid',
      'beneficiary.contact',
      'beneficiary.profile_detail',
      'beneficiary.application_history',
    ],
    headers: ifMatch,
    params: { applicationId: uuid },
    body: daeeAssignSchema,
    responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      const viewer = viewerOf(req);
      await c.daee.assign(viewer.principal, params.applicationId, body, req.get('if-match'));
      return withEtag(await c.applications.get(viewer, params.applicationId), res);
    },
  });

  defineRoute<unknown, { applicationId: string }, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/daee-candidates',
    operationId: 'applications.daee.candidates',
    summary:
      "The project's daee volunteers in an application's region with their gender, the families each teaches, and whether the application's beneficiary may take them",
    permission: 'daee.assign',
    scope: 'application',
    audit: 'none',
    params: { projectId: uuid },
    query: z.object({ applicationId: uuid }),
    responses: { 200: z.array(daeeCandidateSchema), 403: null, 404: null },
    handler: async ({ params, query, req }) =>
      ok(await c.daee.candidates(principalOf(req), params.projectId, query.applicationId)),
  });

  defineRoute<ExamResultRequest, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/exam-results',
    status: 201,
    operationId: 'applications.examResult.create',
    summary:
      "The beneficiary's result of the initial or final exam of a self-reliance family (the family members sit no exam), entered by the project's Official daee or the family's Local daee holding the exam duty; clientUuid makes a resent result the same result",
    permission: 'exam.record',
    scope: 'application',
    audit: 'application.exam_recorded',
    idempotency: 'clientUuid',
    params: { applicationId: uuid },
    body: examResultRequestSchema,
    responses: {
      200: applicationExamResultSchema,
      201: applicationExamResultSchema,
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ params, body, req, res }) =>
      answer(res, await c.exams.record(principalOf(req), params.applicationId, body)),
  });

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/applications/:applicationId/exam-results',
    operationId: 'applications.examResult.list',
    summary: "Every exam result of an application's beneficiary in its project, oldest first",
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    params: { applicationId: uuid },
    responses: { 200: z.array(applicationExamResultSchema), 403: null, 404: null },
    handler: async ({ params, req }) =>
      ok(await c.exams.results(principalOf(req), params.applicationId)),
  });

  defineRoute<ApplicationActionBody, unknown, { applicationId: string; action: ApplicationAction }>(
    router,
    deps,
    {
      ...op,
      method: 'post',
      path: '/applications/:applicationId/actions/:action',
      operationId: 'applications.application.act',
      summary:
        "Perform a workflow action; the engine checks the transition's permission, guards and effects (submit, review, send_for_approval, approve, reject, waitlist, pull_from_waitlist, delete, verify_link, reject_unverified)",
      permission: 'workflow',
      scope: 'application',
      audit: 'application.<action>',
      workflow: { scope: 'application', action: 'path' },
      holdAccess: true,
      sensitiveFields: [
        'application.official_section',
        'beneficiary.nid',
        'beneficiary.contact',
        'beneficiary.profile_detail',
        'beneficiary.application_history',
      ],
      headers: ifMatch,
      params: { applicationId: uuid, action: z.enum(ACTIONS) },
      body: applicationActionSchema,
      responses: { 200: applicationView, 403: null, 404: null, 409: null, 412: null, 422: null },
      handler: async ({ params, body, req, res }) =>
        withEtag(
          await c.applications.act(
            viewerOf(req),
            params.applicationId,
            params.action,
            body ?? {},
            req.get('if-match'),
          ),
          res,
        ),
    },
  );

  defineRoute<unknown, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/applications/:applicationId/timeline',
    operationId: 'applications.timeline.list',
    summary:
      'The steps of the application in order (the audit entries of its state changes), projected per audience',
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    sensitiveFields: ['application.official_section'],
    params: { applicationId: uuid },
    responses: { 200: z.array(timelineEntry), 404: null },
    handler: async ({ params, req }) =>
      ok(await c.applications.timeline(viewerOf(req), params.applicationId)),
  });

  defineRoute<unknown, { limit: number; cursor?: string }, { applicationId: string }>(
    router,
    deps,
    {
      ...op,
      method: 'get',
      path: '/applications/:applicationId/changes',
      operationId: 'applications.change.list',
      summary: 'Change log of the application (old and new values, who, why)',
      permission: 'application.view_official_section',
      scope: 'application',
      audit: 'none',
      params: { applicationId: uuid },
      query: pageQuery.pick({ cursor: true, limit: true }),
      responses: { 200: z.array(fieldChangeView), 404: null },
      handler: async ({ params, query, req }) => {
        const { rows, meta } = await c.applications.changes(
          viewerOf(req),
          params.applicationId,
          query,
        );
        return page(rows, meta);
      },
    },
  );

  defineRoute<UnlockOpen, unknown, { applicationId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/applications/:applicationId/unlocks',
    status: 201,
    operationId: 'applications.unlock.open',
    summary:
      'Open one answer of an approved application for correction, with a reason; the identity, photos, files and calculated answers never open, and one unlock per answer waits at a time',
    permission: 'application.unlock_field',
    scope: 'application',
    audit: 'application.unlock_opened',
    params: { applicationId: uuid },
    body: unlockOpenSchema,
    responses: { 201: unlockView, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req }) =>
      ok(await c.unlocks.open(principalOf(req), params.applicationId, body)),
  });

  defineRoute<UnlockValue, unknown, { unlockId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/application-unlocks/:unlockId/value',
    operationId: 'applications.unlock.fill',
    summary:
      "Enter the new value of an open answer: the owner volunteer (application.update_unlocked_field), or an official of the unlock scope (application.unlock_field) when the application has no volunteer or the answer is the official section's",
    permission: 'workflow',
    scope: 'application',
    audit: 'application.unlock_entered',
    workflow: { scope: 'field_unlock', action: 'fill' },
    params: { unlockId: uuid },
    body: unlockValueSchema,
    responses: { 200: unlockView, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req }) =>
      ok(await c.unlocks.fill(principalOf(req), params.unlockId, body)),
  });

  defineRoute<UnlockDecisionRequest, unknown, { unlockId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/application-unlocks/:unlockId/decision',
    operationId: 'applications.unlock.decide',
    summary:
      'Accept the entered value (the answer changes and locks again) or refuse it with a reason (the old value stays); never by the person who entered it',
    permission: 'application.unlock_field',
    scope: 'application',
    audit: 'application.unlock_decided',
    params: { unlockId: uuid },
    body: unlockDecisionSchema,
    responses: { 200: unlockView, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req }) =>
      ok(await c.unlocks.decide(principalOf(req), params.unlockId, body)),
  });

  defineRoute<UnlockCancel, unknown, { unlockId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/application-unlocks/:unlockId/cancel',
    operationId: 'applications.unlock.cancel',
    summary: 'Cancel an unlock that waits for a step, with a reason; the old value stays',
    permission: 'application.unlock_field',
    scope: 'application',
    audit: 'application.unlock_cancelled',
    params: { unlockId: uuid },
    body: unlockCancelSchema,
    responses: { 200: unlockView, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req }) =>
      ok(await c.unlocks.cancel(principalOf(req), params.unlockId, body)),
  });

  defineRoute<unknown, unknown, { projectId: string; volunteerId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/volunteers/:volunteerId/applications',
    operationId: 'applications.transfer.candidates',
    summary:
      "A volunteer's applications on the project that the caller may hand to another volunteer (the transfer's picker)",
    permission: 'application.transfer',
    scope: 'application',
    audit: 'none',
    params: { projectId: uuid, volunteerId: uuid },
    responses: { 200: z.array(transferCandidate), 403: null },
    handler: async ({ params, req }) =>
      ok(await c.transfers.candidates(principalOf(req), params.projectId, params.volunteerId)),
  });

  defineRoute<TransferRequest, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/transfers',
    operationId: 'applications.transfer.create',
    summary:
      "Hand all or chosen applications of one volunteer to another on an active project, with a reason; optionally move the old volunteer's team and assign the new volunteer in the same request",
    permission: 'application.transfer',
    scope: 'application',
    audit: 'application.transfer',
    idempotency: 'header',
    rateLimit: 'sync',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: transferSchema,
    responses: { 200: transferResult, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      const outcome = await c.transfers.transfer(
        principalOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok(outcome.result);
    },
  });

  defineRoute<ApplicationVolunteersBody, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'put',
    path: '/projects/:projectId/application-volunteers',
    operationId: 'applications.volunteers.put',
    summary:
      'Gives up to 50 tree planting applications that have no volunteer to one volunteer of the project, who visits them and later gives their saplings, each application on its own',
    permission: 'volunteer.assign_project',
    scope: 'application',
    audit: 'application.bulk_volunteer',
    idempotency: 'header',
    rateLimit: 'sync',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: applicationVolunteersSchema,
    responses: { 200: bulkResponse, 403: null, 404: null, 409: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      const outcome = await c.applicationVolunteers.give(
        { principal: principalOf(req), scope: scopeOf(req) },
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok({ results: outcome.results });
    },
  });

  defineRoute<BulkReview, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/bulk/review',
    operationId: 'applications.bulk.review',
    summary:
      'The review screen in bulk: up to 50 applications start their review, are sent for approval or take their approval, each row on its own (API_STANDARDS section 13)',
    permission: 'workflow',
    scope: 'application',
    audit: 'application.bulk_review',
    idempotency: 'header',
    rateLimit: 'sync',
    workflow: { scope: 'application', action: 'body' },
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: bulkReviewSchema,
    responses: { 200: bulkResponse, 403: null, 404: null, 422: null },
    handler: async ({ params, body, req, res }) => {
      const outcome = await c.bulkReview.run(
        principalOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok({ results: outcome.results });
    },
  });

  defineRoute<unknown, { areaId?: string }, { projectId: string }>(router, deps, {
    ...op,
    method: 'get',
    path: '/projects/:projectId/waitlist/next',
    operationId: 'applications.waitlist.next',
    summary:
      'Who a pull of the area would take now (the highest score, then the earliest waitlisted), or null; nothing is held',
    permission: 'application.waitlist',
    scope: 'application',
    audit: 'none',
    params: { projectId: uuid },
    query: nextQuerySchema,
    responses: { 200: nextWaitlistedSchema, 403: null, 404: null, 422: null },
    handler: async ({ params, query, req }) =>
      ok(await c.waitlist.next(principalOf(req), params.projectId, query.areaId)),
  });

  defineRoute<PullNext, unknown, { projectId: string }>(router, deps, {
    ...op,
    method: 'post',
    path: '/projects/:projectId/waitlist/pull-next',
    operationId: 'applications.waitlist.pullNext',
    summary:
      'Pull the next waitlisted application of a quota area into approved: the highest score, then the earliest waitlisted',
    permission: 'application.waitlist',
    scope: 'application',
    audit: 'application.pull_from_waitlist',
    idempotency: 'header',
    rateLimit: 'sync',
    headers: [{ name: 'Idempotency-Key', required: true }],
    params: { projectId: uuid },
    body: pullNextSchema,
    responses: {
      200: z.object({ id: uuid, appNo: z.string().nullable() }),
      403: null,
      404: null,
      409: null,
      422: null,
    },
    handler: async ({ params, body, req, res }) => {
      const outcome = await c.waitlist.pullNext(
        principalOf(req),
        params.projectId,
        req.get('idempotency-key'),
        body,
      );
      if (outcome.replay) c.idempotency.markReplay(res);
      return ok(outcome.pulled);
    },
  });

  defineRoute<
    unknown,
    { limit: number; cursor?: string; type?: string },
    { applicationId: string }
  >(router, deps, {
    tag: 'activities',
    idempotency: 'none',
    rateLimit: 'default',
    method: 'get',
    path: '/applications/:applicationId/activities',
    operationId: 'activities.activity.listForApplication',
    summary: 'Activities of an application (timeline)',
    permission: 'application.view',
    scope: 'application',
    audit: 'none',
    params: { applicationId: uuid },
    query: pageQuery
      .pick({ cursor: true, limit: true })
      .extend({ type: z.string().max(40).optional() }),
    responses: { 200: z.array(activityView), 404: null },
    handler: async ({ params, query, req }) => {
      const { rows, meta } = await c.applications.activities(
        viewerOf(req),
        params.applicationId,
        query,
      );
      return page(rows, meta);
    },
  });

  return router;
}
