import { uuidv7 } from '@css/shared';
import { MAX_SCORE } from '@css/shared/forms';
import { APPLICATION_KIND_LIST, budgetsPerUnit } from '@css/shared/projects';
import { formatCount, formatDate, formatDecimal } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Chip,
  ConfirmDialog,
  DataTable,
  FilterBar,
  ProgressBar,
  RadioGroup,
  SelectField,
  Skeleton,
  Stack,
  Text,
  TextField,
  type ActiveFilter,
  type DataTableExtendedColumn,
} from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type MouseEvent, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { NoDocumentChip, ThroughVolunteerChip } from '../../components/PersonMarks';
import { stateLabel as labelOf, stateTone } from '../../features/applications/status';
import { ApiFailure } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { useMedia } from '../../lib/use-media';
import { ForbiddenContent } from '../AdminLayout';
import { EmptyValue } from '../EmptyValue';
import { AreaFilter } from '../AreaFilter';
import { numberedPaging } from '../list-paging';
import { project as loadProject, PROJECTS_KEY } from '../projects/projects-api';
import { useFramedSession } from '../projects/frame/session-context';
import { useReferenceList, useReferenceName } from '../../features/expenses/expenses-api';
import { canSeeApplications } from '../roles';
import { useTabView } from '../use-tab-view';
import {
  allApplicationRows,
  applicationPage,
  APPLICATIONS_KEY,
  SELECT_ALL_MAX,
  type ApplicationSummary,
  type BulkRowResult,
  bulkReview,
  applicationListFilters,
  FILTER_KEYS,
} from './applications-api';
import { ApplicationPanel } from './ApplicationPanel';
import {
  type ChosenApplication,
  GiveToVolunteerDialog,
  type RefusedApplication,
} from './GiveToVolunteerDialog';
import { MediaBadge } from './MediaBadge';
import { QuotaBars } from './QuotaBars';
import { useRoomWarnings } from './room-warnings';
import './applications.css';
import { ExportButton } from '../../features/exports/ExportButton';
import { LoadError } from '../../components/LoadError';

/** The states the status filter offers, in the order of the cycle. */
const STATES = [
  'needs_verification',
  'submitted',
  'under_review',
  'reviewed',
  'waitlisted',
  'approved',
  'implementation',
  'completed',
  'rejected',
] as const;
const FLAGS = ['public_entry', 'existing_identity', 'identity_repeated'] as const;
/** The states each bulk action moves an application from; a row in another state is left out. */
const BULK_FROM: Record<'send_for_approval' | 'approve', readonly string[]> = {
  // a submitted row passes the start of its review on the way, in the same press
  send_for_approval: ['submitted', 'under_review'],
  approve: ['reviewed'],
};
type BulkAction = 'send_for_approval' | 'approve';
/** What a bulk action did: the rows moved, refused and left out, and the failure that stopped it. */
interface BulkOutcome {
  action: BulkAction;
  done: number;
  failed: number;
  skipped: number;
  stopped: unknown;
  /** The rows the server refused, each with the version it was sent with and why. */
  refused: { row: ApplicationSummary; reason: RefusalReason }[];
}
/** The reasons a refused row is told by; a code the screen does not know is "other". */
type RefusalReason = 'comment_required' | 'stale_version' | 'not_found' | 'state' | 'other';
const REASON_OF = new Map<string, RefusalReason>([
  ['workflow.comment_required', 'comment_required'],
  ['conflict.stale_version', 'stale_version'],
  ['permission.not_found', 'not_found'],
  ['workflow.transition_not_allowed', 'state'],
]);
const reasonOf = (code: string | null): RefusalReason =>
  (code ? REASON_OF.get(code) : undefined) ?? 'other';
/** The rows one bulk request takes (the API's limit). */
const BULK_BATCH = 50;
/** The orders the list offers: as the applications came (the server's default), or the score. */
const BY_SCORE = '-score';
/** The screen from which an application opens beside the list; a narrower one opens its page. */
const BESIDE = '(min-width: 1200px)';
/** The address's name for the application open beside the list. */
const OPEN = 'open';
/** An application's id as the address may carry it; any other value opens nothing. */
const APPLICATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The applications of a project for the office (docs/ui/SCREENS.md, "Application review list
 * and detail"): the filters kept in the address, the search, the rows with their state and waiting
 * time. On a wide screen a row opens its application beside the list, named by the address, where
 * the official decides it and goes on to the next; on a narrower one it opens its review page.
 * Ticked rows start their review or take their approval in one request, each row on its own.
 */
export function ApplicationsPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const t = useTranslations('applications.office');
  const locale = useLocale() as Locale;
  const session = useFramedSession();
  const one = useQuery({
    queryKey: [...PROJECTS_KEY, 'one-plain', projectId],
    queryFn: () => loadProject(projectId),
    enabled: Boolean(me && canSeeApplications(me)),
  });
  if (!me) return null;
  if (!canSeeApplications(me)) return <ForbiddenContent />;
  const name = one.data ? localized(one.data.name, locale) : null;
  // a tree planting session counts saplings: its kinds and numbers show, and each approval names
  // its number, so the list takes no bulk approval
  const perUnit = budgetsPerUnit(session?.project.workflowKey ?? one.data?.workflowKey);
  return (
    <>
      <DocumentTitle title={name ? `${t('title')} · ${name}` : t('title')} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title')}</h2>
      <ApplicationTab projectId={projectId} perUnit={perUnit} />
    </>
  );
}

/** The number of tree planting applications one press gives to a volunteer (the API's limit). */
const GIVE_MAX = 50;

/** What the last "give to a volunteer" did: the applications given and the refused ones. */
interface GiveOutcome {
  done: number;
  refused: { row: ApplicationSummary; code: string | null }[];
}

function ApplicationTab({ projectId, perUnit }: { projectId: string; perUnit: boolean }) {
  const t = useTranslations('applications.office');
  const te = useTranslations('errors');
  const kindName = useReferenceName(APPLICATION_KIND_LIST, perUnit);
  const kinds = useReferenceList(APPLICATION_KIND_LIST, perUnit);
  const ts = useTranslations('applications.status');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const { filters, setFilters, change, q, onSearch, initialSearch, page, cursor, goTo } =
    useTabView(FILTER_KEYS);
  const list = useQuery({
    queryKey: [...APPLICATIONS_KEY, projectId, filters, q, page, cursor],
    queryFn: () => applicationPage(projectId, filters, q, page, cursor),
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [outcome, setOutcome] = useState<BulkOutcome | null>(null);
  const [giving, setGiving] = useState<ApplicationSummary[] | null>(null);
  const [given, setGiven] = useState<GiveOutcome | null>(null);
  const rows = list.data?.data ?? [];
  const beside = useMedia(BESIDE);
  const [params, setParams] = useSearchParams();
  // the application open beside the list; another filter or page closes it with the view
  const asked = params.get(OPEN);
  const openId = beside && asked && APPLICATION_ID.test(asked) ? asked : null;
  // where the open row stood when it was opened: the row that takes its place is the next one
  const [openAt, setOpenAt] = useState(-1);
  const openBeside = (id: string | null) => {
    setOpenAt(id ? rows.findIndex((r) => r.id === id) : -1);
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (id) out.set(OPEN, id);
        else out.delete(OPEN);
        return out;
      },
      { replace: true },
    );
  };
  // a plain press opens the application beside the list; a press for a new tab keeps the link
  const onOpen = (id: string) => (event: MouseEvent) => {
    if (!beside || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    openBeside(id);
  };
  // a tick belongs to the rows it was made on: another page, filter or search starts with none
  const view = JSON.stringify([filters, q, page, cursor]);
  const [tickedView, setTickedView] = useState(view);
  // the whole list is chosen, beyond the rows the page shows; another view chooses again
  const [allChosen, setAllChosen] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  // the one comment the rows refused for want of a comment are sent again with
  const [comment, setComment] = useState('');
  if (tickedView !== view) {
    setTickedView(view);
    setSelected(new Set());
    setAllChosen(false);
  }
  // the approval of the ticked rows is asked once more before it is sent
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  // the comment the approver may give an approval past the target or the budget
  const [approveNote, setApproveNote] = useState('');
  const bulk = useMutation({
    mutationFn: async ({
      action,
      retry,
      note,
    }: {
      action: BulkAction;
      /** The refused rows that asked for a comment, sent again with the one comment. */
      retry?: ApplicationSummary[];
      /** The comment an approval past the target or the budget may carry, for every row. */
      note?: string;
    }): Promise<BulkOutcome> => {
      const targets = retry
        ? retry
        : allChosen
          ? await allApplicationRows(projectId, filters, q)
          : rows.filter((r) => selected.has(r.id));
      // a row the action cannot move is left out and counted on its own, never as a failure
      const sendable = targets.filter((r) => BULK_FROM[action].includes(r.status));
      const results: BulkRowResult[] = [];
      const sentRows = new Map<string, ApplicationSummary>();
      let stopped: unknown = null;
      // the API takes fifty rows a request, each batch under its own key; a batch that fails
      // stops the rest, and what the batches before it did is still told
      for (let i = 0; i < sendable.length && !stopped; i += BULK_BATCH) {
        setProgress({ sent: i, total: sendable.length });
        const batch = sendable.slice(i, i + BULK_BATCH).map((r) => {
          const clientUuid = uuidv7();
          sentRows.set(clientUuid, r);
          return { clientUuid, applicationId: r.id, ifMatch: r.etag };
        });
        try {
          const out = await bulkReview(projectId, uuidv7(), {
            action,
            rows: batch,
            ...(retry ? { comment: comment.trim() } : note ? { comment: note } : {}),
          });
          results.push(...out.results);
        } catch (error) {
          stopped = error;
        }
      }
      const done = results.filter((r) => r.result === 'done').length;
      // a refused row was rolled back, so the version it was sent with still holds for a retry
      const refused = results.flatMap((r) => {
        const row = sentRows.get(r.clientUuid);
        return r.result === 'done' || !row ? [] : [{ row, reason: reasonOf(r.code) }];
      });
      return {
        action,
        done,
        failed: sendable.length - done,
        skipped: targets.length - sendable.length,
        stopped,
        refused,
      };
    },
    onSettled: async () => {
      setConfirmingBulk(false);
      setApproveNote('');
      setProgress(null);
      setAllChosen(false);
      await queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
    },
    // the refused rows stay ticked, each with its reason, for the next try
    onSuccess: (out) => {
      setOutcome(out);
      setSelected(new Set(out.refused.map((r) => r.row.id)));
      if (!out.refused.some((r) => r.reason === 'comment_required')) setComment('');
    },
    onError: () => setSelected(new Set()),
  });
  const refusedOf = new Map(outcome?.refused.map((r) => [r.row.id, r.reason]) ?? []);
  const askedComment = outcome?.refused.filter((r) => r.reason === 'comment_required') ?? [];
  const reasonCounts = [...new Set(outcome?.refused.map((r) => r.reason) ?? [])].map(
    (reason) => [reason, outcome!.refused.filter((r) => r.reason === reason).length] as const,
  );
  const stateLabel = (status: string) => labelOf(ts, status);
  const person = (r: ApplicationSummary) => (
    <span className="admin-person-text">
      <Link
        to={`/admin/applications/${r.id}`}
        className="admin-person-name"
        aria-current={r.id === openId ? 'true' : undefined}
        onClick={onOpen(r.id)}
      >
        {r.beneficiaryName ?? t('unnamed')}
      </Link>
      <span className="admin-person-meta">{r.appNo ?? t('no_number')}</span>
    </span>
  );
  const status = (r: ApplicationSummary) => (
    <span className="admin-badges">
      <Chip tone={stateTone(r.status)}>{stateLabel(r.status)}</Chip>
      {r.flags.includes('public_entry') ? (
        <Chip tone="info">{t('signals.flag.public_entry_short')}</Chip>
      ) : null}
      {r.hasDocument === false ? <NoDocumentChip /> : null}
      {r.hasMobile === false ? <ThroughVolunteerChip /> : null}
      {r.mediaState ? <MediaBadge media={{ state: r.mediaState }} /> : null}
      {refusedOf.has(r.id) ? (
        <Chip tone="warning">{t(`bulk.reason_short.${refusedOf.get(r.id)!}`)}</Chip>
      ) : null}
    </span>
  );
  const waiting = (r: ApplicationSummary) =>
    r.waitingDays === null ? (
      <EmptyValue label={t('none')} />
    ) : (
      t('waiting', { days: formatCount(r.waitingDays, locale) })
    );
  const kindCell = (r: ApplicationSummary) =>
    r.kindCode ? kindName(r.kindCode) : <EmptyValue label={t('none')} />;
  const saplings = (r: ApplicationSummary) =>
    typeof r.requestedUnits !== 'number' && typeof r.approvedUnits !== 'number' ? (
      <EmptyValue label={t('none')} />
    ) : (
      <span className="admin-person-text">
        {typeof r.requestedUnits === 'number' ? (
          <span>{t('saplings.asked', { count: formatCount(r.requestedUnits, locale) })}</span>
        ) : null}
        {typeof r.approvedUnits === 'number' ? (
          <span className="admin-person-meta">
            {t('saplings.approved', { count: formatCount(r.approvedUnits, locale) })}
          </span>
        ) : null}
      </span>
    );
  const unitColumns: DataTableExtendedColumn<ApplicationSummary>[] = perUnit
    ? [
        { id: 'kind', header: t('column.kind'), cell: kindCell, priority: 2 },
        { id: 'saplings', header: t('column.saplings'), cell: saplings, priority: 2 },
      ]
    : [];
  // a form without points gives no score: the column and the order appear once a score exists
  const scored = filters.sort === BY_SCORE || rows.some((r) => typeof r.totalScore === 'number');
  const score = (r: ApplicationSummary) =>
    typeof r.totalScore !== 'number' ? (
      <EmptyValue label={t('none')} />
    ) : (
      formatDecimal(r.totalScore, 2, locale)
    );
  // beside an open application the list keeps who, the score and the state; the rest is in the panel
  const columns: DataTableExtendedColumn<ApplicationSummary>[] = openId
    ? [
        { id: 'person', header: t('column.person'), cell: person, isRowHeader: true },
        ...(scored ? [{ id: 'score', header: t('column.score'), cell: score, numeric: true }] : []),
        { id: 'status', header: t('column.status'), cell: status },
      ]
    : fullColumns();
  function fullColumns(): DataTableExtendedColumn<ApplicationSummary>[] {
    return [
      { id: 'person', header: t('column.person'), cell: person, isRowHeader: true },
      ...(scored
        ? [
            {
              id: 'score',
              header: t('column.score'),
              cell: score,
              numeric: true,
              priority: 2 as const,
            },
          ]
        : []),
      ...unitColumns,
      { id: 'area', header: t('column.area'), cell: (r) => <Area row={r} />, priority: 2 },
      { id: 'status', header: t('column.status'), cell: status },
      {
        id: 'submitted',
        header: t('column.submitted'),
        cell: (r) => (r.submittedAt ? formatDate(r.submittedAt) : <EmptyValue label={t('none')} />),
        priority: 3,
      },
      { id: 'waiting', header: t('column.waiting'), cell: waiting, priority: 3, numeric: true },
    ];
  }
  // the columns the list gives up beside the panel are told in it, while the row is on the page
  const openRow = rows.find((r) => r.id === openId);
  // the next application: the row after the open one, or the row that took its place once a
  // move took it out of the list the filters show
  const nextAt = openRow ? rows.indexOf(openRow) + 1 : openAt;
  const nextRow = nextAt >= 0 ? rows.at(nextAt) : undefined;
  const openLead = openRow
    ? [
        { label: t('column.area'), value: <Area row={openRow} /> },
        ...(openRow.waitingDays === null
          ? []
          : [{ label: t('column.waiting'), value: waiting(openRow) }]),
      ]
    : undefined;
  const activeFilters: ActiveFilter[] = [
    ...(filters.sort === BY_SCORE
      ? [
          {
            id: 'sort',
            label: `${t('sort.label')}: ${t('sort.score')}`,
            onRemove: () => change({ sort: undefined }),
          },
        ]
      : []),
    ...(filters.status
      ? [
          {
            id: 'status',
            label: `${t('filter.status')}: ${stateLabel(filters.status)}`,
            onRemove: () => change({ status: undefined }),
          },
        ]
      : []),
    ...(filters.flag
      ? [
          {
            id: 'flag',
            label: `${t('filter.flag')}: ${t(`signals.flag.${filters.flag as 'public_entry'}`)}`,
            onRemove: () => change({ flag: undefined }),
          },
        ]
      : []),
    ...(filters.kind
      ? [
          {
            id: 'kind',
            label: `${t('filter.kind')}: ${kindName(filters.kind)}`,
            onRemove: () => change({ kind: undefined }),
          },
        ]
      : []),
    ...(filters.withoutVolunteer
      ? [
          {
            id: 'withoutVolunteer',
            label: t('filter.without_volunteer'),
            onRemove: () => change({ withoutVolunteer: undefined }),
          },
        ]
      : []),
    ...(filters.divisionId
      ? [
          {
            id: 'area',
            label: t('filter.group_area'),
            onRemove: () =>
              change({
                divisionId: undefined,
                districtId: undefined,
                upazilaId: undefined,
                unionId: undefined,
              }),
          },
        ]
      : []),
  ];
  const meta = list.data?.meta;
  // a row the list no longer holds (another official moved it) leaves the selection, so the bar
  // counts only the rows the buttons act on
  const chosen = rows.filter((r) => selected.has(r.id));
  const shownSelection = new Set(chosen.map((r) => r.id));
  // a submitted row passes the start of its review on the way, in the same press
  const canSendAll =
    chosen.length > 0 &&
    chosen.every((r) => r.status === 'submitted' || r.status === 'under_review');
  const canApproveAll = chosen.length > 0 && chosen.every((r) => r.status === 'reviewed');
  // the ticked rows of this page, given to a volunteer at most fifty at a time
  const canGive = !allChosen && chosen.length > 0 && chosen.length <= GIVE_MAX;
  const finishGiving = (
    rowsGiven: ApplicationSummary[],
    result: {
      done: number;
      refused: RefusedApplication[];
    },
  ) => {
    const refused = result.refused.flatMap((r) => {
      const row = rowsGiven.find((g) => g.id === r.id);
      return row ? [{ row, code: r.code }] : [];
    });
    setGiving(null);
    setGiven({ done: result.done, refused });
    setSelected(new Set(refused.map((r) => r.row.id)));
    void queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
  };
  const reasonOfCode = (code: string | null) =>
    code && te.has(code as never) ? te(code as never) : tc('state.error.text');
  const total = typeof meta?.total === 'number' ? meta.total : null;
  const allCount = Math.min(total ?? 0, SELECT_ALL_MAX);
  // the whole list is offered once every row the page shows is ticked and more rows match
  const offerAll =
    !allChosen &&
    total !== null &&
    total > rows.length &&
    chosen.length > 0 &&
    chosen.length === rows.length;
  const bulkCount = allChosen ? allCount : shownSelection.size;
  // a bulk approval asked about reads what it would pass, the target or the budget
  const roomWarnings = useRoomWarnings(projectId, bulkCount, confirmingBulk);
  return (
    <>
      {given ? (
        <Alert tone={given.refused.length ? 'warning' : 'success'} onDismiss={() => setGiven(null)}>
          <Stack gap={1}>
            {given.done ? (
              <span>{t('give.done', { count: formatCount(given.done, locale) })}</span>
            ) : null}
            {given.refused.length ? (
              <span>{t('give.refused', { count: formatCount(given.refused.length, locale) })}</span>
            ) : null}
            {given.refused.map(({ row, code }) => (
              <Text key={row.id} size="small">
                {t('give.refused_row', {
                  name: row.beneficiaryName ?? row.appNo ?? t('unnamed'),
                  reason: reasonOfCode(code),
                })}
              </Text>
            ))}
          </Stack>
        </Alert>
      ) : null}
      {outcome ? (
        <Alert
          tone={outcome.stopped || outcome.refused.length ? 'warning' : 'info'}
          onDismiss={() => setOutcome(null)}
        >
          <Stack gap={1}>
            <span>
              {t('bulk.outcome', {
                done: formatCount(outcome.done, locale),
                failed: formatCount(outcome.failed, locale),
              })}
              {outcome.skipped
                ? ` ${t('bulk.skipped', { count: formatCount(outcome.skipped, locale) })}`
                : null}
              {outcome.stopped
                ? ` ${outcome.stopped instanceof ApiFailure ? outcome.stopped.message : tc('state.error.text')}`
                : null}
            </span>
            {reasonCounts.map(([reason, count]) => (
              <Text key={reason} size="small">
                {t('bulk.reason_line', {
                  count: formatCount(count, locale),
                  reason: t(`bulk.reason.${reason}`),
                })}
              </Text>
            ))}
            {askedComment.length ? (
              <Stack direction="row" gap={1} align="end" wrap>
                <TextField label={t('bulk.comment_label')} value={comment} onChange={setComment} />
                <Button
                  variant="secondary"
                  size="small"
                  disabled={!comment.trim()}
                  loading={bulk.isPending}
                  onClick={() =>
                    bulk.mutate({
                      action: outcome.action,
                      retry: askedComment.map((r) => r.row),
                    })
                  }
                >
                  {t('bulk.retry')}
                </Button>
              </Stack>
            ) : null}
          </Stack>
        </Alert>
      ) : null}
      {bulk.error ? (
        <Alert tone="error">
          {bulk.error instanceof ApiFailure ? bulk.error.message : tc('state.error.text')}
        </Alert>
      ) : null}
      <RadioGroup
        label={t('queue.label')}
        orientation="horizontal"
        value={filters.status === 'needs_verification' ? 'verification' : 'all'}
        options={[
          { value: 'all', label: t('queue.all') },
          { value: 'verification', label: t('queue.verification') },
        ]}
        onChange={(id: string) =>
          change({ status: id === 'verification' ? 'needs_verification' : undefined })
        }
      />
      <QuotaBars
        projectId={projectId}
        pulls={!perUnit}
        area={{
          divisionId: filters.divisionId,
          districtId: filters.districtId,
          upazilaId: filters.upazilaId,
          unionId: filters.unionId,
        }}
      />
      <ExportButton
        list="applications"
        projectId={projectId}
        filters={{ ...applicationListFilters(filters), q }}
      />
      <div className={openId ? 'application-split' : undefined}>
        <DataTable
          label={t('table')}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          rowLabel={(r) => r.beneficiaryName ?? r.appNo ?? r.id}
          selectionMode="multiple"
          selectedIds={shownSelection}
          onSelectionChange={setSelected}
          bulkActions={
            <>
              {offerAll ? (
                <Button variant="text" size="small" onClick={() => setAllChosen(true)}>
                  {t('bulk.select_all', { count: formatCount(allCount, locale) })}
                </Button>
              ) : null}
              {allChosen ? (
                <>
                  <Text>{t('bulk.all_selected', { count: formatCount(allCount, locale) })}</Text>
                  {total !== null && total > SELECT_ALL_MAX ? (
                    <Text tone="muted">
                      {t('bulk.cap', { max: formatCount(SELECT_ALL_MAX, locale) })}
                    </Text>
                  ) : null}
                  <Button variant="text" size="small" onClick={() => setAllChosen(false)}>
                    {t('bulk.clear')}
                  </Button>
                </>
              ) : null}
              {progress ? (
                <Text tone="muted">
                  {t('bulk.progress', {
                    sent: formatCount(progress.sent, locale),
                    total: formatCount(progress.total, locale),
                  })}
                </Text>
              ) : null}
              <Button
                variant="secondary"
                size="small"
                disabled={!(allChosen || canSendAll)}
                loading={bulk.isPending}
                onClick={() => bulk.mutate({ action: 'send_for_approval' })}
              >
                {t('action.send_for_approval')}
              </Button>
              {perUnit ? (
                <Button
                  variant="primary"
                  size="small"
                  disabled={!canGive}
                  onClick={() => setGiving(chosen)}
                >
                  {t('give.action')}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="small"
                  disabled={!(allChosen || canApproveAll)}
                  loading={bulk.isPending}
                  onClick={() => setConfirmingBulk(true)}
                >
                  {t('action.approve')}
                </Button>
              )}
            </>
          }
          loading={list.isPending}
          error={
            list.error ? (
              <LoadError error={list.error} onRetry={() => void list.refetch()} />
            ) : undefined
          }
          emptyTitle={t('empty')}
          toolbar={
            <FilterBar
              onSearch={onSearch}
              initialSearch={initialSearch}
              searchPlaceholder={t('search')}
              collapsible
              activeFilters={activeFilters}
              onClearFilters={() => setFilters({})}
            >
              <>
                <AreaFilter
                  legend={t('filter.group_area')}
                  filters={filters}
                  change={change}
                  levels={4}
                />
                <fieldset className="admin-filter-group">
                  <legend>{t('filter.group_other')}</legend>
                  {scored ? (
                    <SelectField
                      label={t('sort.label')}
                      value={filters.sort === BY_SCORE ? BY_SCORE : 'arrival'}
                      options={[
                        { value: 'arrival', label: t('sort.arrival') },
                        { value: BY_SCORE, label: t('sort.score') },
                      ]}
                      onChange={(id) => change({ sort: id === BY_SCORE ? BY_SCORE : undefined })}
                    />
                  ) : null}
                  <SelectField
                    label={t('filter.status')}
                    value={filters.status ?? ''}
                    options={STATES.map((s) => ({ value: s, label: stateLabel(s) }))}
                    onChange={(id) => change({ status: id || undefined })}
                  />
                  <SelectField
                    label={t('filter.flag')}
                    value={filters.flag ?? ''}
                    options={FLAGS.map((f) => ({ value: f, label: t(`signals.flag.${f}`) }))}
                    onChange={(id) => change({ flag: id || undefined })}
                  />
                  {perUnit ? (
                    <>
                      <SelectField
                        label={t('filter.kind')}
                        value={filters.kind ?? ''}
                        options={(kinds.data ?? []).map((k) => ({
                          value: k.code,
                          label: kindName(k.code),
                        }))}
                        onChange={(id) => change({ kind: id || undefined })}
                      />
                      <SelectField
                        label={t('filter.volunteer')}
                        value={filters.withoutVolunteer ?? ''}
                        options={[{ value: 'true', label: t('filter.without_volunteer') }]}
                        onChange={(id) => change({ withoutVolunteer: id || undefined })}
                      />
                    </>
                  ) : null}
                </fieldset>
              </>
            </FilterBar>
          }
          cursorPagination={
            meta
              ? numberedPaging({
                  meta,
                  shown: rows.length,
                  page,
                  goTo,
                  locale,
                  summary: (values) => t('summary', values),
                })
              : undefined
          }
          cardRenderer={(r) => (
            <div className="admin-person-card">
              <div className="admin-person-card-head">{person(r)}</div>
              {status(r)}
              {scored && typeof r.totalScore === 'number' ? (
                <ProgressBar
                  label={`${t('column.score')}: ${formatDecimal(r.totalScore, 2, locale)}`}
                  value={r.totalScore}
                  max={MAX_SCORE}
                  size="small"
                  showValue={false}
                />
              ) : null}
              <span className="admin-person-meta">
                <Area row={r} />
                {r.waitingDays === null ? null : <> · {waiting(r)}</>}
              </span>
            </div>
          )}
        />
        {openId ? (
          <ApplicationPanel
            applicationId={openId}
            lead={openLead}
            onNext={nextRow ? () => openBeside(nextRow.id) : undefined}
            onClose={() => openBeside(null)}
          />
        ) : null}
      </div>
      {list.isPending ? <Skeleton shape="row" /> : null}
      {giving ? (
        <GiveToVolunteerDialog
          projectId={projectId}
          applications={giving.map((r): ChosenApplication => ({ id: r.id, etag: r.etag }))}
          onClose={() => setGiving(null)}
          onDone={(result) => finishGiving(giving, result)}
        />
      ) : null}
      <ConfirmDialog
        open={confirmingBulk}
        title={t('bulk_approve_confirm.title', {
          n: bulkCount,
          count: formatCount(bulkCount, locale),
        })}
        consequences={[t('dialog.approve_note')]}
        message={
          roomWarnings.length ? (
            <Stack gap={1}>
              <Alert tone="warning">
                {roomWarnings.map((w) => (
                  <Text key={w}>{w}</Text>
                ))}
              </Alert>
              <TextField
                label={t('decision.room.comment')}
                hint={t('decision.room.comment_help')}
                value={approveNote}
                onChange={setApproveNote}
              />
            </Stack>
          ) : undefined
        }
        confirmLabel={t('action.approve')}
        pending={bulk.isPending}
        onConfirm={() => bulk.mutate({ action: 'approve', note: approveNote.trim() || undefined })}
        onCancel={() => {
          setConfirmingBulk(false);
          setApproveNote('');
        }}
      />
    </>
  );
}

/** The union and the district of the application's address, by name. */
function Area({ row }: { row: ApplicationSummary }) {
  const locale = useLocale() as Locale;
  const text = [row.unionName?.[locale], row.districtName?.[locale]].filter(Boolean).join(', ');
  return text ? <>{text}</> : <EmptyValue label="—" />;
}
