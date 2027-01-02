import {
  DISTRIBUTION_OUTCOMES,
  type DistributionOutcome,
  type DistributionRowBody,
  distributionRowBodySchema,
  keepsWaiting,
  OUTCOME_RULES,
  photosNeeded,
  ROW_PHOTOS_MAX,
} from '@css/shared/distribution';
import { formatCount, formatTime, isoDateInDhaka } from '@css/shared/format';
import type { OutboxState } from '@css/shared/sync';
import {
  Alert,
  BulkList,
  BulkRow,
  type BulkState,
  Button,
  FormBar,
  CameraCapture,
  type CapturedPhoto,
  Card,
  Chip,
  EmptyState,
  FieldHeader,
  Skeleton,
  type StatusKey,
  Text,
} from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import type { Locale } from '@css/shared/i18n';
import type { DistributionSet } from '../../api/schemas';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useOnline } from '../../components/shell/use-online';
import type { QueuedRow, RowPhoto } from '../../offline/distribution-store';
import { photoMessage } from '../applications/use-local-records';
import { failureReason } from '../sync/failure-reason';
import {
  emptyDraft,
  type RowDraft,
  RowDetails,
  type RowErrors,
  type RowField,
  saplingPhotoOf,
  takesUnits,
  unitsTyped,
} from './RowDetails';
import { rowIssueText } from './row-issues';
import { fromCamera, fromGallery } from './row-photo';
import { loadDistributionStore, todayKey, useToday } from './use-today';
import './distribution.css';

/** How each outcome shows as a state chip: its words, with a tone that fits it. */
const OUTCOME_STATUS: Record<DistributionOutcome, StatusKey> = {
  distributed: 'completed',
  partial: 'implementation',
  later: 'submitted',
  absent: 'needs_verification',
  shortage: 'waitlisted',
  damaged: 'rejected',
  deceased_relocated: 'closed',
};
const SYNC_STATUS: Record<OutboxState, StatusKey> = {
  pending: 'sync_pending',
  syncing: 'sync_syncing',
  synced: 'sync_synced',
  failed: 'sync_failed',
};
const ROW_FIELDS: readonly RowField[] = ['reason', 'laterDate', 'items', 'status', 'units'];
const isOutcome = (value: string | null | undefined): value is DistributionOutcome =>
  (DISTRIBUTION_OUTCOMES as readonly string[]).includes(value ?? '');

/**
 * Where the camera is taking a photo for: a row's own photo, the day's group photo, or a new
 * photo in place of a saved row's photo the office refused.
 */
type CameraFor =
  | { kind: 'row'; applicationId: string; name: string; kindCode: string | null }
  | { kind: 'group' }
  | { kind: 'retake'; photoId: string; name: string };

/**
 * Today's distribution on the volunteer's phone: the approved applications still waiting for a
 * package, as the phone holds them from the last sync, under a head that shows how many of the
 * day's people are done. Each row takes an outcome with what that outcome asks (a reason, a later
 * day, the items received, a photo): "received" is its large main action, which opens the camera
 * in the same press where the photo rule asks a photo of each person, with "absent" and "later"
 * beside each other under it. Several rows at once take "received", and one save keeps every
 * changed row in the phone's outbox, so the work goes on without network and reaches the office
 * when the network returns.
 */
export function TodayPage() {
  const t = useTranslations('distribution.today');
  return (
    <AccountPage title={() => t('title')} ownHeader>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <TodayView />
        </>
      )}
    </AccountPage>
  );
}

function TodayView() {
  const { projectId = '' } = useParams();
  const tm = useTranslations('projects.mine');
  const t = useTranslations('distribution.today');
  // the day the page opened is the distribution day of everything saved from it
  const [today] = useState(() => isoDateInDhaka(new Date()));
  const data = useToday(projectId, today);
  const back = { label: tm('back'), to: `/my-projects/${projectId}` };
  if (data.isPending || data.error)
    return (
      <>
        <FieldHeader title={t('title')} back={back} />
        {data.error ? (
          <LoadError error={data.error} onRetry={() => void data.refetch()} />
        ) : (
          <Skeleton shape="card" />
        )}
      </>
    );
  const { set, rows, groupTaken } = data.data;
  return (
    <div className="distribution-page">
      {set ? (
        <TodayList
          projectId={projectId}
          today={today}
          set={set}
          rows={rows}
          groupTaken={groupTaken}
          back={back}
        />
      ) : (
        <>
          <FieldHeader title={t('title')} back={back} />
          <EmptyState icon="folder" title={t('no_data')} />
        </>
      )}
    </div>
  );
}

function TodayList({
  projectId,
  today,
  set,
  rows,
  groupTaken,
  back,
}: {
  projectId: string;
  today: string;
  set: DistributionSet;
  rows: QueuedRow[];
  groupTaken: boolean;
  back: { label: string; to: string };
}) {
  const t = useTranslations('distribution.today');
  const tc = useTranslations('common');
  const to = useTranslations('distribution.outcome');
  const tp = useTranslations('distribution.photos');
  const ta = useTranslations('applications.sync');
  const te = useTranslations('errors');
  const tq = useTranslations('sync');
  const locale = useLocale() as Locale;
  const online = useOnline();
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [errors, setErrors] = useState<Record<string, RowErrors>>({});
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [camera, setCamera] = useState<CameraFor | null>(null);
  const [groupPhoto, setGroupPhoto] = useState<RowPhoto | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // photos taken and still being made smaller: a save before they are ready would miss them
  const [preparing, setPreparing] = useState(0);
  const [params, setParams] = useSearchParams();
  const retake = params.get('retake');

  // each application's row the phone kept today, and an older one not yet sent (a night without
  // network); rows come newest first, the newest stays. An outcome after which the application
  // still waits (absent, later, short, damaged, a part given) keeps it in the list beside its row
  const savedToday = new Map<string, QueuedRow>();
  for (const row of rows)
    if (
      (isoDateInDhaka(row.createdAt) === today || row.state !== 'synced') &&
      !savedToday.has(row.applicationId)
    )
      savedToday.set(row.applicationId, row);
  const waitingIds = new Set(set.waiting.map((w) => w.applicationId));
  /**
   * On work counted in units, how many an application still waits for: what the last pull left,
   * less what the rows this phone gave since then (not yet in that pull) handed over; null on
   * work in packages.
   */
  const leftOf = (id: string): number | null => {
    if (!set.countsUnits) return null;
    const w = set.waiting.find((a) => a.applicationId === id);
    const given = rows
      .filter(
        (r) =>
          r.applicationId === id &&
          r.ahead &&
          r.units !== null &&
          isOutcome(r.outcome) &&
          OUTCOME_RULES[r.outcome].handsOver,
      )
      .reduce((sum, r) => sum + r.units!, 0);
    return Math.max(0, (w?.approvedUnits ?? 0) - (w?.givenUnits ?? 0) - given);
  };
  // a row that gave fewer saplings than were left keeps its application waiting for the rest
  const open = set.waiting.filter((w) => {
    const row = savedToday.get(w.applicationId);
    return (
      !row ||
      (isOutcome(row.outcome) && keepsWaiting(row.outcome)) ||
      (leftOf(w.applicationId) ?? 0) > 0
    );
  });
  const openIds = new Set(open.map((w) => w.applicationId));
  // rows kept today whose application no longer waits (a pull after the office took them)
  const elsewhere = [...savedToday.values()].filter((r) => !waitingIds.has(r.applicationId));
  // the saved list holds the rows whose application left the waiting list
  const gone = [...savedToday.values()]
    .filter((r) => waitingIds.has(r.applicationId) && !openIds.has(r.applicationId))
    .concat(elsewhere);
  const needsGroup = photosNeeded(set.photoRule, 'distributed').group;
  // where the rule asks a photo of each person, "received" and the camera are one press
  const photoOfEach = photosNeeded(set.photoRule, 'distributed').own;
  const people = open.length + gone.length;
  const canPartial = set.packageItems.length >= 2;
  const changed = Object.keys(drafts).length;

  const nameOf = (id: string) =>
    set.waiting.find((w) => w.applicationId === id)?.beneficiaryName ?? t('unnamed');
  const unit = set.countsUnits ? 'sapling' : 'package';

  // the sync centre sends a refused photo here: its row's camera opens, once
  useEffect(() => {
    if (!retake) return;
    let alive = true;
    void loadDistributionStore()
      .then((store) => store.retakeTarget(projectId, retake))
      .catch(() => null)
      .then((target) => {
        if (!alive) return;
        setParams(
          (p) => {
            p.delete('retake');
            return p;
          },
          { replace: true },
        );
        if (target)
          setCamera({
            kind: 'retake',
            photoId: target.photoId,
            name: target.beneficiaryName ?? nameOf(target.applicationId),
          });
        else setNotice({ tone: 'error', text: t('retake_gone') });
      });
    return () => {
      alive = false;
    };
    // the address names the photo once; the names around it do not start it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retake, projectId]);
  const choose = (id: string, outcome: DistributionOutcome) => {
    const left = leftOf(id);
    // a row that hands over starts at the saplings still to give; a damage asks its own number
    const start = left !== null && OUTCOME_RULES[outcome].handsOver ? String(left) : '';
    setDrafts((all) => ({
      ...all,
      // a new outcome keeps the photos taken for the row
      [id]: { ...emptyDraft(outcome, start), photos: all[id]?.photos ?? [] },
    }));
    setErrors(({ [id]: _gone, ...rest }) => rest);
    setNotice(null);
    setExpanded(id);
  };
  const clear = (id: string) => {
    setDrafts(({ [id]: _gone, ...rest }) => rest);
    setErrors(({ [id]: _gone, ...rest }) => rest);
    if (expanded === id) setExpanded(null);
  };
  const receiveSelected = () => {
    for (const id of selected) if (!drafts[id]) choose(id, 'distributed');
    setSelected(new Set());
    setExpanded(null);
  };

  /** Keeps the new photo for the row, and only then lets the refused one go. */
  const replace = async (photoId: string, photo: RowPhoto) => {
    try {
      const store = await loadDistributionStore();
      if (!(await store.retakePhoto({ photoId, photo }))) {
        setNotice({ tone: 'error', text: t('retake_gone') });
        return;
      }
      setNotice({ tone: 'success', text: t('retaken') });
      await queryClient.invalidateQueries({ queryKey: todayKey(projectId, today) });
    } catch (error) {
      setNotice({
        tone: 'error',
        text:
          photoMessage(error, tq) ?? (error instanceof Error ? error.message : t('retake_gone')),
      });
    }
  };
  const addPhotos = (target: CameraFor, photos: RowPhoto[]) => {
    if (!photos.length) return;
    if (target.kind === 'retake') {
      void replace(target.photoId, photos[0]!);
      return;
    }
    if (target.kind === 'group') {
      setGroupPhoto(photos[photos.length - 1]!);
      return;
    }
    // photos chosen past the row's limit are not kept, and the person is told so
    const before = drafts[target.applicationId]?.photos.length ?? 0;
    if (before + photos.length > ROW_PHOTOS_MAX)
      setNotice({
        tone: 'error',
        text: t('photo_limit', { count: formatCount(ROW_PHOTOS_MAX, locale) }),
      });
    setDrafts((all) => {
      const draft = all[target.applicationId];
      return draft
        ? {
            ...all,
            // a row carries at most its limit: a photo past it is not kept
            [target.applicationId]: {
              ...draft,
              photos: [...draft.photos, ...photos].slice(0, ROW_PHOTOS_MAX),
            },
          }
        : all;
    });
  };
  /** Closes the camera and holds the save until its photos are ready for what they were taken for. */
  const take = async (prepare: () => Promise<RowPhoto[]>) => {
    const target = camera;
    setCamera(null);
    if (!target) return;
    setPreparing((n) => n + 1);
    try {
      addPhotos(target, await prepare());
    } finally {
      setPreparing((n) => n - 1);
    }
  };
  const captured = (photo: CapturedPhoto) => take(async () => [await fromCamera(photo)]);
  const chosen = (files: File[]) => take(() => Promise.all(files.map(fromGallery)));

  /** The row's body and its problems, read against the shared rules and the photo rule. */
  const check = (id: string, draft: RowDraft) => {
    const rule = OUTCOME_RULES[draft.outcome];
    const reason = draft.reason.trim();
    const left = leftOf(id);
    const asksUnits = left !== null && takesUnits(draft.outcome);
    const units = asksUnits ? unitsTyped(draft.units) : null;
    const body: Omit<DistributionRowBody, 'clientUuid' | 'photoCount'> = {
      outcome: draft.outcome,
      on: today,
      ...(rule.reason !== 'none' && reason ? { reason } : {}),
      ...(rule.laterDate && draft.laterDate ? { laterDate: draft.laterDate } : {}),
      ...(rule.items
        ? {
            items: set.packageItems.map((p) => ({
              code: p.code,
              received: draft.items.includes(p.code),
            })),
          }
        : {}),
      ...(rule.status && draft.status ? { status: draft.status } : {}),
      ...(units !== null ? { units } : {}),
    };
    const problems: RowErrors = {};
    if (asksUnits && units === null) problems.units = t('units_needed');
    // more than the application still waits for is never given
    else if (asksUnits && rule.handsOver && units! > left!)
      problems.units = t('units_over', { count: formatCount(left!, locale) });
    const parsed = distributionRowBodySchema.safeParse({
      ...body,
      clientUuid: id,
      photoCount: draft.photos.length,
    });
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        const message = rowIssueText(issue, {
          has: (key) => te.has(key as never),
          text: (key) => te(key as never),
          photoLimit: t('photo_limit', { count: formatCount(ROW_PHOTOS_MAX, locale) }),
          invalid: t('row_invalid'),
        });
        if (ROW_FIELDS.includes(field as RowField)) problems[field as RowField] ??= message;
        else if (field === 'photoCount') problems.photos ??= message;
      }
    if (draft.photos.length < photosNeeded(set.photoRule, draft.outcome).own)
      problems.photos ??= t('photo_needed');
    return { body, problems };
  };

  const save = async () => {
    setNotice(null);
    const entries = Object.entries(drafts);
    if (!entries.length) {
      setNotice({ tone: 'error', text: t('nothing_to_save') });
      return;
    }
    const checked = entries.map(([id, draft]) => ({ id, draft, ...check(id, draft) }));
    const wrong = checked.filter((c) => Object.keys(c.problems).length > 0);
    if (wrong.length) {
      setErrors(Object.fromEntries(wrong.map((c) => [c.id, c.problems])));
      setExpanded(wrong[0]!.id);
      setNotice({
        tone: 'error',
        text: t('fix_rows', { count: formatCount(wrong.length, locale) }),
      });
      return;
    }
    const handsOver = checked.some((c) => photosNeeded(set.photoRule, c.draft.outcome).group);
    if (handsOver && !groupTaken && !groupPhoto) {
      setNotice({ tone: 'error', text: t('group_missing') });
      return;
    }
    setSaving(true);
    const store = await loadDistributionStore();
    let group = groupPhoto;
    const done: string[] = [];
    try {
      for (const c of checked) {
        const carriesGroup = group && photosNeeded(set.photoRule, c.draft.outcome).group;
        await store.queueRow({
          projectId,
          applicationId: c.id,
          row: c.body,
          photos: c.draft.photos,
          ...(carriesGroup ? { groupPhoto: group! } : {}),
        });
        if (carriesGroup) group = null;
        done.push(c.id);
      }
      setNotice({ tone: 'success', text: online ? t('saved_online') : t('saved_offline') });
    } catch (error) {
      setNotice({
        tone: 'error',
        text:
          photoMessage(error, tq) ??
          (error instanceof Error ? error.message : t('nothing_to_save')),
      });
    } finally {
      setDrafts((all) =>
        Object.fromEntries(Object.entries(all).filter(([id]) => !done.includes(id))),
      );
      setGroupPhoto(group);
      setExpanded(null);
      setSaving(false);
      await queryClient.invalidateQueries({ queryKey: todayKey(projectId, today) });
    }
  };

  const stateOf = (outcome: string | null | undefined): BulkState | undefined =>
    isOutcome(outcome) ? { status: OUTCOME_STATUS[outcome], label: to(outcome) } : undefined;
  const syncOf = (row: QueuedRow): BulkState => ({
    status: SYNC_STATUS[row.state],
    label: row.state === 'synced' ? t('sent') : ta(row.state),
  });
  const metaOf = (appNo: string | null, village: string | null, id: string) => {
    const where = village
      ? t('meta', { appNo: appNo ?? t('no_number'), village })
      : (appNo ?? t('no_number'));
    const left = leftOf(id);
    return left === null ? where : t('meta_units', { where, count: formatCount(left, locale) });
  };
  const actionable = open.map((w) => w.applicationId);

  return (
    <>
      <FieldHeader
        title={t('title')}
        back={back}
        subtitle={
          open.length > 0 ? t('left', { count: formatCount(open.length, locale) }) : undefined
        }
        progress={
          people > 0
            ? {
                label: t('progress', {
                  done: formatCount(gone.length, locale),
                  total: formatCount(people, locale),
                }),
                value: gone.length,
                max: people,
              }
            : undefined
        }
      />
      {notice && (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      )}
      {needsGroup && (
        <Card
          title={tp('group')}
          icon="camera"
          action={
            groupTaken || groupPhoto ? (
              <Chip tone="success">{groupPhoto ? t('group_ready') : t('group_taken')}</Chip>
            ) : undefined
          }
        >
          <div className="distribution-stack">
            <Text tone="muted">{t('group_text')}</Text>
            <div>
              <Button
                variant="secondary"
                size="small"
                startIcon="camera"
                onClick={() => setCamera({ kind: 'group' })}
              >
                {t('group_take')}
              </Button>
            </div>
          </div>
        </Card>
      )}
      {open.length === 0 ? (
        <EmptyState icon="success" title={t('empty', { unit })} />
      ) : (
        <>
          {selected.size > 0 && (
            <div>
              <Button size="small" startIcon="check" onClick={receiveSelected}>
                {t('mark_selected')}
              </Button>
            </div>
          )}
          <BulkList
            label={t('list', { unit })}
            selectAllLabel={t('select_all')}
            allSelected={actionable.length > 0 && actionable.every((id) => selected.has(id))}
            someSelected={selected.size > 0}
            onSelectAll={(all) => setSelected(new Set(all ? actionable : []))}
            selectedCount={selected.size}
          >
            {open.map((w) => {
              const id = w.applicationId;
              const draft = drafts[id];
              const name = w.beneficiaryName ?? t('unnamed');
              const ownPhotos = draft ? photosNeeded(set.photoRule, draft.outcome).own : 0;
              // the row this phone kept today (or an older one not yet sent) beside the server's
              const kept = savedToday.get(id);
              const keptToday = kept && isoDateInDhaka(kept.createdAt) === today;
              const had = (o: string) => w.outcome === o || kept?.outcome === o;
              // a partly given package takes only the rest of it, and damaged goods count once;
              // saplings are counted, so a loss may follow a part given, on any day
              const lost = (o: DistributionOutcome) => set.countsUnits && OUTCOME_RULES[o].damages;
              const choices = DISTRIBUTION_OUTCOMES.filter(
                (o) =>
                  o !== 'distributed' &&
                  (o !== 'partial' || canPartial) &&
                  (!had('partial') || lost(o)) &&
                  (o !== 'damaged' || set.countsUnits || !had('damaged')) &&
                  o !== draft?.outcome,
              );
              const keptState = kept ? stateOf(kept.outcome) : undefined;
              // the two met most stand beside each other under "received", the rest in the menu
              const beside = (['absent', 'later'] as const).filter((o) => choices.includes(o));
              const behind = choices.filter((o) => o !== 'absent' && o !== 'later');
              return (
                <BulkRow
                  key={id}
                  title={name}
                  meta={metaOf(w.appNo, w.village, id)}
                  selected={selected.has(id)}
                  onSelect={(on) =>
                    setSelected((s) => {
                      const next = new Set(s);
                      if (on) next.add(id);
                      else next.delete(id);
                      return next;
                    })
                  }
                  state={
                    draft
                      ? stateOf(draft.outcome)
                      : keptState
                        ? keptToday
                          ? {
                              ...keptState,
                              label: t('today_outcome', { outcome: keptState.label }),
                            }
                          : keptState
                        : stateOf(w.outcome)
                  }
                  syncState={kept ? syncOf(kept) : undefined}
                  photoState={
                    ownPhotos > 0
                      ? draft!.photos.length >= ownPhotos
                        ? { status: 'photo_verified', label: t('photo_taken') }
                        : { status: 'photo_pending', label: t('photo_needed') }
                      : undefined
                  }
                  quickAction={{
                    label: photoOfEach > 0 ? t('received_photo') : t('received'),
                    icon: photoOfEach > 0 ? 'camera' : 'check',
                    // a second press, after a camera closed without a photo, opens it again
                    onClick: () => {
                      if (draft?.outcome !== 'distributed') choose(id, 'distributed');
                      if ((draft?.photos.length ?? 0) < photoOfEach)
                        setCamera({ kind: 'row', applicationId: id, name, kindCode: w.kindCode });
                    },
                    disabled:
                      draft?.outcome === 'distributed' && draft.photos.length >= photoOfEach,
                  }}
                  sideActions={beside.map((o) => ({
                    id: o,
                    label: to(o),
                    onSelect: () => choose(id, o),
                  }))}
                  menuActions={behind.map((o) => ({
                    id: o,
                    label: to(o),
                    onSelect: () => choose(id, o),
                  }))}
                  expanded={expanded === id}
                  onExpandedChange={(on) => setExpanded(on ? id : null)}
                >
                  {draft ? (
                    <RowDetails
                      draft={draft}
                      photosNeeded={ownPhotos}
                      packageItems={set.packageItems}
                      countsUnits={set.countsUnits}
                      unitsLeft={leftOf(id)}
                      photo={set.countsUnits ? saplingPhotoOf(w.kindCode) : null}
                      today={today}
                      errors={errors[id] ?? {}}
                      onChange={(next) => {
                        setDrafts((all) => ({ ...all, [id]: next }));
                        // a number typed again is checked again at the save
                        if (next.units !== draft.units)
                          setErrors(({ [id]: row, ...rest }) =>
                            row ? { ...rest, [id]: { ...row, units: undefined } } : rest,
                          );
                      }}
                      onTakePhoto={() =>
                        setCamera({ kind: 'row', applicationId: id, name, kindCode: w.kindCode })
                      }
                      onClear={() => clear(id)}
                    />
                  ) : kept?.state === 'failed' ? (
                    <Text tone="error" size="small">
                      {failureReason(te, kept.failureCode, null, ta('failed'))}
                    </Text>
                  ) : undefined}
                </BulkRow>
              );
            })}
          </BulkList>
        </>
      )}
      {gone.length > 0 && (
        <BulkList label={t('saved_title')}>
          {gone.map((r) => (
            <BulkRow
              key={r.clientUuid}
              title={
                waitingIds.has(r.applicationId)
                  ? nameOf(r.applicationId)
                  : (r.beneficiaryName ?? t('unnamed'))
              }
              meta={formatTime(r.createdAt, locale)}
              state={stateOf(r.outcome)}
              syncState={syncOf(r)}
            >
              {r.state === 'failed' ? (
                <Text tone="error" size="small">
                  {failureReason(te, r.failureCode, null, ta('failed'))}
                </Text>
              ) : undefined}
            </BulkRow>
          ))}
        </BulkList>
      )}
      <FormBar
        label={tc('action.bar')}
        stick="always"
        note={t('changed_count', { count: formatCount(changed, locale) })}
      >
        <Button startIcon="save" loading={saving || preparing > 0} onClick={() => void save()}>
          {t('save')}
        </Button>
      </FormBar>
      {camera && (
        <CameraCapture
          open
          label={
            camera.kind === 'group'
              ? t('group_camera')
              : camera.kind === 'row' && set.countsUnits
                ? t('camera_sapling', { name: camera.name, kind: saplingPhotoOf(camera.kindCode) })
                : t('camera_title', { name: camera.name })
          }
          source={set.photoSource === 'camera_only' ? 'camera' : 'camera_or_gallery'}
          onClose={() => setCamera(null)}
          onCapture={(photo) => void captured(photo)}
          {...(set.photoSource === 'camera_or_gallery'
            ? { onGallery: (files: File[]) => void chosen(files) }
            : {})}
        />
      )}
    </>
  );
}
