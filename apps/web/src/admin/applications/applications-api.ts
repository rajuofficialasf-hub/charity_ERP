import { answerValueSchema } from '@css/shared';
import type { StatusReportDecision } from '@css/shared/distribution';
import type { Answer } from '@css/shared/forms';
import { api, ApiFailure } from '../../api/client';
import type {
  ApplicationEvidence,
  ApplicationExamResult,
  ApplicationExamResultRecord,
  ApplicationSummary,
  ApplicationVisit,
  ApplicationVisitRecord,
  ApprovalRoom,
  BulkReview,
  BulkRowResult,
  CommentReason,
  DaeeCandidate,
  FieldChange,
  OfficeAction,
  OfficeApplication,
  OfficeApplicationPage,
  OfficeApplicationRecord,
  OfficeTimelineEntry,
  NextWaitlisted,
  PulledApplication,
  ScoreItem,
  Unlock,
} from '../../api/schemas';
import { listQuery } from '../list-query';
import { PAGE_SIZE, pageParams } from '../list-paging';

export type {
  ApplicationEvidence,
  ApplicationExamResult,
  ApplicationSummary,
  ApplicationVisit,
  BulkRowResult,
  CommentReason,
  DaeeCandidate,
  FieldChange,
  OfficeAction,
  OfficeApplication,
  OfficeTimelineEntry,
  ScoreItem,
};

/** The comment reasons, to read them from a refusal's details. */
const COMMENT_REASONS = [
  'against_score',
  'quota_full',
  'same_person',
  'family_match',
] as const satisfies readonly CommentReason[];
// the list holds every reason the API may name: one missing from it fails the typecheck
const everyReasonListed: Exclude<CommentReason, (typeof COMMENT_REASONS)[number]> extends never
  ? true
  : never = true;
void everyReasonListed;

/** The identity number an application's answers give, read from its answer, or null. */
export function identityNumberOf(a: OfficeApplication): string | null {
  return textAnswerOf(a, 'nid_or_birth_reg');
}

/** The text an application's answer under a standard column holds, trimmed; null when empty. */
export function textAnswerOf(a: OfficeApplication, standardColumn: string): string | null {
  const field = a.form.sections
    .flatMap((s) => s.fields)
    .find((f) => f.standardColumn === standardColumn);
  const answer = field ? a.answers.find((x) => x.fieldKey === field.fieldKey) : undefined;
  const parsed = answer ? answerValueSchema.safeParse(answer.value) : undefined;
  const value = parsed?.success && 'v' in parsed.data ? parsed.data.v : undefined;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The filters kept in the address; the division and the upazila only lead to the district and the union. */
export const FILTER_KEYS = [
  'sort',
  'status',
  'divisionId',
  'districtId',
  'upazilaId',
  'unionId',
  'flag',
  'kind',
  'withoutVolunteer',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type FilterValues = Partial<Record<FilterKey, string>>;

export const APPLICATIONS_KEY = ['admin', 'applications'] as const;
export const applicationKey = (id: string) => ['admin', 'applications', id] as const;

/**
 * The filters the application list's API reads: the division and the upazila only narrow the
 * address picker on the page, the district and the union filter the rows.
 */
export function applicationListFilters(filters: FilterValues): FilterValues {
  const { divisionId: _division, upazilaId: _upazila, ...sent } = filters;
  return sent;
}

export function applicationPage(
  projectId: string,
  filters: FilterValues,
  q: string,
  page: number,
  cursor: string | null,
) {
  const sent = applicationListFilters(filters);
  return api<OfficeApplicationPage>(
    `/projects/${projectId}/applications${listQuery({
      ...sent,
      q: q || undefined,
      ...pageParams(page, cursor),
      limit: String(PAGE_SIZE),
      include: 'total',
    })}`,
    { envelope: true },
  );
}

export const officeApplication = (id: string) =>
  api<OfficeApplicationRecord>(`/applications/${id}`, { envelope: true });

export const officeTimeline = (id: string) =>
  api<OfficeTimelineEntry[]>(`/applications/${id}/timeline`);

export const changeLog = (id: string) =>
  api<FieldChange[]>(`/applications/${id}/changes${listQuery({ limit: '50' })}`);

export const officeAct = (
  id: string,
  etag: string,
  action: OfficeAction,
  body: {
    reason?: string;
    message?: string;
    comment?: string;
    linkBeneficiaryId?: string;
    ownerVolunteerId?: string;
    /** On tree planting, the saplings an approval fixes. */
    approvedUnits?: number;
  } = {},
) =>
  api<OfficeApplicationRecord>(`/applications/${id}/actions/${action}`, {
    method: 'POST',
    body,
    headers: { 'If-Match': etag },
    envelope: true,
  });

/**
 * "পরেরজনকে আনুন": the next waitlisted application of the area moves into approved. The key makes
 * a repeat of the same click answer the same person.
 */
export const pullNext = (
  projectId: string,
  key: string,
  body: { areaId?: string; comment?: string },
) =>
  api<PulledApplication>(`/projects/${projectId}/waitlist/pull-next`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    envelope: true,
  });

/** Who a pull of the area would take now; nothing is held, so the pull may take another. */
export const nextWaitlisted = (projectId: string, areaId?: string) =>
  api<NextWaitlisted>(`/projects/${projectId}/waitlist/next${listQuery({ areaId })}`);

/** The comment reasons a refused decision names, when the server asked for a comment. */
export const askedComments = (error: unknown): CommentReason[] | null =>
  error instanceof ApiFailure && error.code === 'workflow.comment_required'
    ? error.details
        .map((d) => d.path)
        .filter(
          (p): p is CommentReason =>
            p !== undefined && (COMMENT_REASONS as readonly string[]).includes(p),
        )
    : null;

/** Opens one answer of an approved application for correction, saying why. */
export const openUnlock = (applicationId: string, fieldKey: string, reason: string) =>
  api<Unlock>(`/applications/${applicationId}/unlocks`, {
    method: 'POST',
    body: { fieldKey, reason },
  });

/** Accepts the entered value, or sends it back with a reason. */
export const decideUnlock = (
  unlockId: string,
  decision: 'accept' | 'refuse',
  texts: { reason?: string; message?: string } = {},
) =>
  api<Unlock>(`/application-unlocks/${unlockId}/decision`, {
    method: 'POST',
    body: {
      decision,
      ...(texts.reason ? { reason: texts.reason } : {}),
      ...(texts.message ? { message: texts.message } : {}),
    },
  });

/** Ends a waiting unlock with a reason; the old value stays. */
export const cancelUnlock = (unlockId: string, reason: string) =>
  api<Unlock>(`/application-unlocks/${unlockId}/cancel`, { method: 'POST', body: { reason } });

/** An official's decision on the death or relocation reported on the application's distribution. */
export const decideReport = (
  applicationId: string,
  decision: StatusReportDecision,
  reason: string,
) =>
  api<unknown>(`/applications/${applicationId}/distribution/status-report/${decision}`, {
    method: 'POST',
    body: { reason },
  });

/** The most applications a bulk action takes when the official chooses the whole list. */
export const SELECT_ALL_MAX = 1000;

/**
 * Every row of the list the filters and the search give, read by cursor a hundred at a time, at
 * most `max`: the rows a bulk action over the whole list sends, each with its own version.
 */
export async function allApplicationRows(
  projectId: string,
  filters: FilterValues,
  q: string,
  max = SELECT_ALL_MAX,
): Promise<ApplicationSummary[]> {
  const rows: ApplicationSummary[] = [];
  let cursor: string | null = null;
  do {
    const page: OfficeApplicationPage = await api<OfficeApplicationPage>(
      `/projects/${projectId}/applications${listQuery({
        // the order does not matter to a bulk action, and only the default order reads by cursor
        ...applicationListFilters({ ...filters, sort: undefined }),
        q: q || undefined,
        ...(cursor ? { cursor } : {}),
        limit: '100',
      })}`,
      { envelope: true },
    );
    rows.push(...page.data);
    cursor = page.meta.nextCursor ?? null;
  } while (cursor && rows.length < max);
  return rows.slice(0, max);
}

/** One answer of the review checklist, with the version the page read. */
export const answerReviewCheck = (
  id: string,
  etag: string,
  itemCode: string,
  body: { result: 'ok' } | { result: 'problem'; comment: string },
) =>
  api<OfficeApplicationRecord>(`/applications/${id}/review-checks/${itemCode}`, {
    method: 'PUT',
    body,
    headers: { 'If-Match': etag },
    envelope: true,
  });

/** The approving আলেম's zakat decision, with the version the page read. */
export const decideZakat = (
  id: string,
  etag: string,
  body: { decision: 'eligible' | 'not_eligible'; comment?: string },
) =>
  api<OfficeApplicationRecord>(`/applications/${id}/zakat-decision`, {
    method: 'PUT',
    body,
    headers: { 'If-Match': etag },
    envelope: true,
  });

/** The purchase evidence of a self-reliance application. */
export const applicationEvidence = (id: string) =>
  api<ApplicationEvidence>(`/applications/${id}/evidence`);

/** Verifies a placard or a voucher, with the version of the application the page read. */
export const verifyEvidenceItem = (id: string, itemId: string, etag: string) =>
  api<ApplicationEvidence>(`/applications/${id}/evidence/${itemId}/verify`, {
    method: 'POST',
    body: {},
    headers: { 'If-Match': etag },
  });

/** Sends a placard or a voucher back to its sender with the reason. */
export const returnEvidenceItem = (id: string, itemId: string, etag: string, reason: string) =>
  api<ApplicationEvidence>(`/applications/${id}/evidence/${itemId}/return`, {
    method: 'POST',
    body: { reason },
    headers: { 'If-Match': etag },
  });

/** Closes the stopped work of a tube well as not installed, with the reason. */
export const closeNotInstalled = (id: string, etag: string, reason: string) =>
  api<ApplicationEvidence>(`/applications/${id}/evidence/not-installed`, {
    method: 'POST',
    body: { reason },
    headers: { 'If-Match': etag },
  });

/** Completes the evidence once all of it is verified, which completes the application. */
export const completeEvidence = (id: string, etag: string) =>
  api<ApplicationEvidence>(`/applications/${id}/evidence/complete`, {
    method: 'POST',
    body: {},
    headers: { 'If-Match': etag },
  });

/**
 * Records a field visit; the same client id sent again answers the same visit. On tree planting
 * it names the photos that follow and, with an approval, the saplings it recommends.
 */
export const recordVisit = (
  id: string,
  body: {
    clientUuid: string;
    comment: string;
    recommendation: ApplicationVisit['recommendation'];
    recommendedUnits?: number;
    photoCount?: number;
  },
) =>
  api<ApplicationVisitRecord>(`/applications/${id}/visits`, {
    method: 'POST',
    body,
    envelope: true,
  });

/** The office asks for another visit of a tree planting application, with what to look at. */
export const requestRevisit = (id: string, etag: string, comment: string) =>
  api<OfficeApplicationRecord>(`/applications/${id}/revisit-request`, {
    method: 'POST',
    body: { comment },
    headers: { 'If-Match': etag },
    envelope: true,
  });

/**
 * Whether the application's session counts saplings (tree planting): only there does the record
 * say whether the visit an approval waits for is in.
 */
export const countsUnits = (a: { visitRecorded?: boolean | null }) =>
  typeof a.visitRecorded === 'boolean';

/**
 * The number an approval of saplings starts from: what the newest visit that recommends the
 * approval recommends, else the number an earlier approval fixed, else the number asked.
 */
export function unitsToApprove(a: OfficeApplication): number | null {
  const recommended = [...(a.visits ?? [])]
    .reverse()
    .find((v) => v.recommendation === 'approve' && v.recommendedUnits)?.recommendedUnits;
  return recommended ?? a.approvedUnits ?? a.requestedUnits ?? null;
}

/** The দায়ী volunteers of the project who may teach this family, each marked whether allowed. */
export const daeeCandidates = (projectId: string, applicationId: string) =>
  api<DaeeCandidate[]>(
    `/projects/${projectId}/daee-candidates?applicationId=${encodeURIComponent(applicationId)}`,
  );

/** Gives the family its Local দায়ী, with the version the page read. */
export const assignDaee = (id: string, etag: string, volunteerUserId: string) =>
  api<OfficeApplicationRecord>(`/applications/${id}/daee`, {
    method: 'PUT',
    body: { volunteerUserId },
    headers: { 'If-Match': etag },
    envelope: true,
  });

/** Records the beneficiary's exam result; the same client id sent again answers the same result. */
export const recordExamResult = (
  id: string,
  body: {
    clientUuid: string;
    type: ApplicationExamResult['type'];
    heldOn: string;
    passed: boolean;
    score?: number;
  },
) =>
  api<ApplicationExamResultRecord>(`/applications/${id}/exam-results`, {
    method: 'POST',
    body,
    envelope: true,
  });

export const saveAnswers = (id: string, etag: string, answers: Answer[]) =>
  api<OfficeApplicationRecord>(`/applications/${id}`, {
    method: 'PATCH',
    body: { answers },
    headers: { 'If-Match': etag },
    envelope: true,
  });

/** The review screen's bulk action; the key makes a repeat of the request answer the same results. */
export const bulkReview = (
  projectId: string,
  key: string,
  body: {
    action: 'send_for_approval' | 'approve';
    rows: { clientUuid: string; applicationId: string; ifMatch: string }[];
    /** One comment for every row's decision. */
    comment?: string;
  },
) =>
  api<BulkReview>(`/projects/${projectId}/bulk/review`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
  });

/**
 * Tree planting applications that have no volunteer given to one volunteer of the project, each
 * with the version the list showed; each is decided on its own.
 */
export const giveToVolunteer = (
  projectId: string,
  key: string,
  body: {
    volunteerUserId: string;
    applications: { clientUuid: string; applicationId: string; ifMatch: string }[];
  },
) =>
  api<BulkReview>(`/projects/${projectId}/application-volunteers`, {
    method: 'PUT',
    body,
    headers: { 'Idempotency-Key': key },
  });

/** The room a number of approvals has under the project's target and budget, read before they are sent. */
export const approvalRoomKey = (projectId: string, count: number) =>
  ['projects', projectId, 'approval-room', count] as const;
export const approvalRoom = (projectId: string, count: number) =>
  api<ApprovalRoom>(`/projects/${projectId}/approval-room?count=${count}`);
