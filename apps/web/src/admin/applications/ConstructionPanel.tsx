import { formatCount, formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Card,
  Chip,
  ConfirmDialog,
  Disclosure,
  Stack,
  Text,
  Timeline,
  type TimelineStatus,
} from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { LoadError } from '../../components/LoadError';
import {
  completeHouse,
  HOUSE_PHOTO,
  houseProgress,
  type HouseProgress,
  type HouseStage,
  type HouseUpdate,
  saveVoucher,
  stepBack,
  withdrawUpdate,
} from '../../features/construction/progress-api';
import { ISSUES_KEY } from '../../features/issues/issues-api';
import { PhotoRow } from '../../features/photos/PhotoRow';
import { useAuth } from '../../lib/auth';
import { PhotosDialog } from '../PhotosDialog';
import { housesKey } from '../projects/construction/construction-api';
import { canListProjects } from '../roles';
import { applicationKey, type OfficeApplication } from './applications-api';
import { ProgressDialog } from './ProgressDialog';
import { SuccessionDialog } from './SuccessionDialog';
import { SuccessionHistory } from './SuccessionHistory';
import { type WorkOf, workOfRecord } from '../projects/construction/work-kind';

const OUTCOME_TONE = { in_progress: 'info', stage_done: 'success', blocked: 'error' } as const;
const STEP_STATUS: Record<HouseStage['status'], TimelineStatus> = {
  completed: 'done',
  in_progress: 'current',
  blocked: 'current',
  pending: 'upcoming',
};

/** What an official is about to do with the house. */
type Step =
  | { kind: 'complete' }
  | { kind: 'step_back'; stage: HouseStage }
  | { kind: 'withdraw'; update: HouseUpdate };
/** What was done, for the page's notice. */
export type ConstructionStep = Step['kind'] | 'record' | 'voucher' | 'photo' | 'succession';

/**
 * The construction of a house on its review page: each stage with its dates and its updates, who
 * wrote them and their photos, the problems still open, the vouchers for those who may see them,
 * and what the completion still waits for. An official of the area writes the day's progress,
 * moves the house back to a finished stage with a reason, and completes it. When the owner died or
 * moved away, the final approver decides who receives the house or that it is not built.
 */
export function ConstructionPanel({
  application: a,
  onChanged,
}: {
  application: OfficeApplication;
  onChanged: (step: ConstructionStep) => Promise<unknown>;
}) {
  const t = useTranslations('construction.progress');
  const work = workOfRecord(a);
  // a house shows its stages once its people start; a tube well once its first advance is sent
  const shown = Boolean(work) && (a.status !== 'approved' || a.stage !== null);
  const w = { work: work?.kind ?? 'house' };
  const house = useQuery({
    queryKey: [...applicationKey(a.id), 'construction'],
    queryFn: () => houseProgress(a.id),
    enabled: shown,
  });
  if (!shown) return null;
  if (!house.data)
    return house.error ? (
      <Card title={t('title', w)} headingLevel={2}>
        <LoadError
          title={t('load_failed', w)}
          error={house.error}
          onRetry={() => void house.refetch()}
        />
      </Card>
    ) : null;
  return (
    <HouseCard work={work!} house={house.data} projectId={a.projectId} onChanged={onChanged} />
  );
}

function HouseCard({
  work,
  house: h,
  projectId,
  onChanged,
}: {
  work: WorkOf;
  house: HouseProgress;
  projectId: string;
  onChanged: (step: ConstructionStep) => Promise<unknown>;
}) {
  const t = useTranslations('construction.progress');
  const w = { work: work.kind };
  const ts = useTranslations('construction.succession');
  const to = useTranslations('applications.office');
  const te = useTranslations('common.state.error');
  const locale = useLocale() as Locale;
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step | null>(null);
  const [writing, setWriting] = useState<HouseStage | null>(null);
  const [photosTo, setPhotosTo] = useState<string | null>(null);
  const [addingVoucher, setAddingVoucher] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const changed = (what: ConstructionStep) =>
    Promise.all([
      onChanged(what),
      queryClient.invalidateQueries({ queryKey: housesKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: ISSUES_KEY }),
    ]);
  const act = useMutation({
    mutationFn: ({ step: s, reason }: { step: Step; reason: string }) =>
      s.kind === 'complete'
        ? completeHouse(h.applicationId, h.etag)
        : s.kind === 'step_back'
          ? stepBack(h.applicationId, h.etag, { stage: s.stage.key, reason: reason.trim() })
          : withdrawUpdate(h.applicationId, s.update.id),
    onSuccess: (_, { step: s }) => changed(s.kind),
    // the house changed in between: it is read again, so the next try starts from what it is now
    onError: () =>
      queryClient.invalidateQueries({ queryKey: [...applicationKey(h.applicationId)] }),
    onSettled: () => setStep(null),
  });
  const failure = act.error
    ? act.error instanceof ApiFailure
      ? act.error.status === 412
        ? to('stale')
        : [act.error.message, ...act.error.details.map((d) => d.message)].filter(Boolean).join(' ')
      : te('text')
    : null;
  const ask = (next: Step) => {
    act.reset();
    setStep(next);
  };
  const count = (n: number) => formatCount(n, locale);
  const stageName = (key: string) => {
    const stage = h.stages.find((s) => s.key === key);
    return stage ? localized(stage.label, locale) : key;
  };
  const current = h.stages.find((s) => s.key === h.currentStage);
  const { missing } = h;
  const left = [
    ...(missing.stages ? [t('missing.stages', { count: count(missing.stages) })] : []),
    ...(missing.photosOf.length
      ? [t('missing.photos_of', { stages: missing.photosOf.map(stageName).join(', ') })]
      : []),
    ...(missing.photosWaiting
      ? [t('missing.photos_waiting', { count: count(missing.photosWaiting) })]
      : []),
    ...(missing.openIssues ? [t('missing.issues', { count: count(missing.openIssues) })] : []),
  ];
  const addsPhotos = h.mayRecord || h.mayStepBack;
  const entry = (u: HouseUpdate) => (
    <UpdateEntry
      key={u.id}
      update={u}
      stage={stageName(u.stage)}
      onWithdraw={u.mayWithdraw ? () => ask({ kind: 'withdraw', update: u }) : undefined}
      onAddPhotos={
        addsPhotos && !u.withdrawn && u.photoFileIds.length < u.photoCount
          ? () => setPhotosTo(u.id)
          : undefined
      }
    />
  );

  return (
    <Card
      title={t('title', w)}
      headingLevel={2}
      action={
        <Stack direction="row" gap={1} wrap>
          {h.mayRecord && current ? (
            <Button variant="secondary" size="small" onClick={() => setWriting(current)}>
              {t('record')}
            </Button>
          ) : null}
          {h.mayComplete && left.length === 0 ? (
            <Button variant="primary" size="small" onClick={() => ask({ kind: 'complete' })}>
              {t('complete')}
            </Button>
          ) : null}
        </Stack>
      }
    >
      <Stack gap={3}>
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        <SuccessionHistory successions={h.successions} />
        {h.completed && (h.outcome === null || h.outcome === work.staged.doneOutcome) ? (
          <Alert tone="success">
            {h.completed.by
              ? t('completed_by', {
                  ...w,
                  name: h.completed.by.name,
                  date: formatDate(h.completed.at),
                })
              : t('completed_on', { ...w, date: formatDate(h.completed.at) })}
          </Alert>
        ) : null}
        {h.mayComplete && left.length ? (
          <Alert tone="info" title={t('missing.title')}>
            <ul className="house-missing">
              {left.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {missing.openIssues && me && canListProjects(me) ? (
          <Link to={`/admin/projects/${projectId}/issues`}>
            {t('open_issues', { ...w, count: count(missing.openIssues) })}
          </Link>
        ) : null}
        <Timeline
          label={t('stages', w)}
          steps={h.stages.map((s) => ({
            id: s.key,
            title: localized(s.label, locale),
            status: STEP_STATUS[s.status],
            time: daysOf(s, t),
            comment: stageBody(s, h, {
              entry,
              t,
              count,
              onStepBack: h.mayStepBack ? () => ask({ kind: 'step_back', stage: s }) : undefined,
            }),
          }))}
        />
        {h.vouchers ? (
          <Vouchers
            vouchers={h.vouchers}
            onAdd={h.mayAddVoucher ? () => setAddingVoucher(true) : undefined}
          />
        ) : null}
        {h.mayDecideSuccession ? (
          <div>
            <Button variant="text" size="small" onClick={() => setDeciding(true)}>
              {ts('action')}
            </Button>
          </div>
        ) : null}
      </Stack>
      {deciding ? (
        <SuccessionDialog
          house={h}
          onDone={() => {
            setDeciding(false);
            void changed('succession');
          }}
          onClose={() => setDeciding(false)}
        />
      ) : null}
      {writing ? (
        <ProgressDialog
          house={h}
          stage={writing}
          projectId={projectId}
          onSaved={() => void changed('record')}
          onClose={() => setWriting(null)}
        />
      ) : null}
      {photosTo ? (
        <PhotosDialog
          kind={HOUSE_PHOTO}
          entityType="activity"
          entityId={photosTo}
          texts={{
            title: t('photos.title'),
            field: t('dialog.photos'),
            hint: t('dialog.photos_hint'),
            failed: t('photos.failed'),
          }}
          onClose={() => setPhotosTo(null)}
          onSent={() => changed('photo')}
        />
      ) : null}
      {addingVoucher ? (
        <PhotosDialog
          kind="voucher"
          entityType="application"
          entityId={h.applicationId}
          accept={VOUCHER_TYPES}
          texts={{
            title: t('voucher.add'),
            field: t('voucher.field'),
            hint: t('voucher.hint'),
            failed: t('voucher.failed'),
          }}
          onClose={() => setAddingVoucher(false)}
          onSent={() => changed('voucher')}
        />
      ) : null}
      {step ? (
        <ConfirmDialog
          open
          {...confirmOf(step, t, locale)}
          pending={act.isPending}
          onConfirm={(reason) => act.mutate({ step, reason })}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </Card>
  );
}

const VOUCHER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

type Words = ReturnType<typeof useTranslations<'construction.progress'>>;

/** The days of a stage: from its start to its end, or since when it is at work. */
function daysOf(s: HouseStage, t: Words): string | undefined {
  if (!s.startedAt) return undefined;
  const from = formatDate(s.startedAt);
  if (!s.completedAt) return t('since', { date: from });
  const until = formatDate(s.completedAt);
  return from === until ? from : t('from_to', { from, until });
}

/** A stage's state in words, its last update, the earlier ones folded, and the move back to it. */
function stageBody(
  s: HouseStage,
  h: HouseProgress,
  {
    entry,
    t,
    count,
    onStepBack,
  }: {
    entry: (u: HouseUpdate) => ReactNode;
    t: Words;
    count: (n: number) => string;
    onStepBack: (() => void) | undefined;
  },
): ReactNode {
  const own = h.updates.filter((u) => u.stage === s.key);
  const last = own.find((u) => !u.withdrawn);
  const earlier = own.filter((u) => u !== last);
  const back = s.status === 'completed' ? onStepBack : undefined;
  if (!own.length) return undefined;
  return (
    <Stack gap={1}>
      {last ? entry(last) : null}
      {earlier.length ? (
        <Disclosure title={t('earlier')} hint={count(earlier.length)} headingLevel={3}>
          <Stack gap={2}>{earlier.map(entry)}</Stack>
        </Disclosure>
      ) : null}
      {back ? (
        <div>
          <Button variant="text" size="small" onClick={back}>
            {t('step_back.action')}
          </Button>
        </div>
      ) : null}
    </Stack>
  );
}

/** One update: the day, its writer, what it says, its photos and what may still be done to it. */
function UpdateEntry({
  update: u,
  stage,
  onWithdraw,
  onAddPhotos,
}: {
  update: HouseUpdate;
  stage: string;
  onWithdraw?: () => void;
  onAddPhotos?: () => void;
}) {
  const t = useTranslations('construction.progress');
  const locale = useLocale() as Locale;
  const day = formatDate(u.on);
  const name = u.by ? t('by', { date: day, name: u.by.name }) : day;
  const waiting = u.photoCount - u.photoFileIds.length;
  return (
    <div role="group" aria-label={`${stage}, ${name}`}>
      <Stack gap={1}>
        <Stack direction="row" gap={1} wrap align="center">
          <Text>{name}</Text>
          <Chip tone={u.withdrawn ? 'neutral' : OUTCOME_TONE[u.outcome]} size="small">
            {t(`outcome.${u.outcome}`)}
          </Chip>
        </Stack>
        {u.comment ? <Text>{u.comment}</Text> : null}
        {u.withdrawn ? (
          <Text tone="muted">
            {t('withdrawn', { date: formatDate(u.withdrawn.at), name: u.withdrawn.by?.name ?? '' })}
            {u.withdrawn.reason ? ` ${t('reason', { reason: u.withdrawn.reason })}` : ''}
          </Text>
        ) : null}
        {u.photoFileIds.length ? (
          <PhotoRow
            title={`${stage}, ${day}`}
            photos={u.photoFileIds.map((fileId, i) => ({
              fileId,
              alt: t('photo', { stage, number: i + 1 }),
            }))}
          />
        ) : null}
        {waiting > 0 && !u.withdrawn ? (
          <Text tone="muted">
            {t('missing.photos_waiting', { count: formatCount(waiting, locale) })}
          </Text>
        ) : null}
        {onWithdraw || onAddPhotos ? (
          <Stack direction="row" gap={1} wrap>
            {onAddPhotos ? (
              <Button variant="text" size="small" startIcon="camera" onClick={onAddPhotos}>
                {t('photos.title')}
              </Button>
            ) : null}
            {onWithdraw ? (
              <Button variant="text" size="small" onClick={onWithdraw}>
                {t('withdraw.action')}
              </Button>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </div>
  );
}

/** The vouchers officials attached to the house: photos open large, a PDF is saved. */
function Vouchers({
  vouchers,
  onAdd,
}: {
  vouchers: NonNullable<HouseProgress['vouchers']>;
  onAdd: (() => void) | undefined;
}) {
  const t = useTranslations('construction.progress.voucher');
  const save = useMutation({ mutationFn: saveVoucher });
  const photos = vouchers.filter((v) => v.mime.startsWith('image/'));
  const papers = vouchers.filter((v) => !v.mime.startsWith('image/'));
  if (!vouchers.length && !onAdd) return null;
  return (
    <section aria-label={t('title')}>
      <Stack gap={2}>
        <Text>
          <strong>{t('title')}</strong>
        </Text>
        <Text tone="muted">{vouchers.length ? t('note') : t('none')}</Text>
        {photos.length ? (
          <PhotoRow
            title={t('title')}
            photos={photos.map((v, i) => ({
              fileId: v.fileId,
              alt: t('photo', { number: i + 1, date: formatDate(v.at) }),
            }))}
          />
        ) : null}
        {save.isError ? <Alert tone="error">{t('save_failed')}</Alert> : null}
        {papers.length || onAdd ? (
          <Stack direction="row" gap={1} wrap>
            {papers.map((v, i) => (
              <Button
                key={v.fileId}
                variant="secondary"
                size="small"
                startIcon="download"
                onClick={() => save.mutate(v.fileId)}
              >
                {t('paper', { number: i + 1, date: formatDate(v.at) })}
              </Button>
            ))}
            {onAdd ? (
              <Button variant="text" size="small" startIcon="add" onClick={onAdd}>
                {t('add')}
              </Button>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </section>
  );
}

/** The words of the dialog that asks before a step. */
function confirmOf(step: Step, t: Words, locale: Locale) {
  switch (step.kind) {
    case 'complete':
      return {
        title: t('complete_dialog.title'),
        message: t('complete_dialog.message'),
        consequences: [
          t('complete_dialog.cost'),
          t('complete_dialog.photos'),
          t('complete_dialog.closed'),
        ],
        confirmLabel: t('complete'),
      };
    case 'step_back':
      return {
        title: t('step_back.title', { stage: localized(step.stage.label, locale) }),
        message: t('step_back.message'),
        tone: 'danger' as const,
        reasonRequired: true,
        reasonLabel: t('step_back.reason'),
        confirmLabel: t('step_back.action'),
      };
    case 'withdraw':
      return {
        title: t('withdraw.title'),
        message: t('withdraw.message'),
        confirmLabel: t('withdraw.action'),
      };
  }
}
