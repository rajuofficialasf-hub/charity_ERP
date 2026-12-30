import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import type { OutboxState } from '@css/shared/sync';
import {
  Alert,
  Button,
  CameraCapture,
  type CapturedPhoto,
  Card,
  Chip,
  Form,
  FormSubmitButton,
  FormTextField,
  LinkButton,
  Skeleton,
  StatusChip,
  type StatusKey,
  Text,
} from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { fromPaisa, isAmount, toPaisa } from '@css/shared/projects';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { useOnline } from '../../components/shell/use-online';
import type {
  EvidenceApplication,
  EvidencePhoto,
  QueuedEvidence,
} from '../../offline/evidence-store';
import { useSchemaResolver } from '../../lib/form-schema';
import { fromCamera, fromGallery } from '../distribution/row-photo';
import { amountOnly, taka } from '../expenses/amounts';
import { failureReason } from '../sync/failure-reason';
import {
  type ApplicationEvidence,
  evidenceKey,
  loadEvidenceStore,
  paidKey,
  queuedKey,
  readEvidence,
  usePaidApplications,
  useEvidenceAfterSync,
  useEvidenceWork,
  useMissingFamily,
  useQueuedEvidence,
} from './evidence-api';
import './evidence.css';

const SYNC_STATUS: Record<OutboxState, StatusKey> = {
  pending: 'sync_pending',
  syncing: 'sync_syncing',
  synced: 'sync_synced',
  failed: 'sync_failed',
};
const ITEM_TONE = { submitted: 'info', verified: 'success', rejected: 'error' } as const;

/**
 * The purchase evidence of one self-reliance family on the volunteer's phone: the placard photo
 * and the vouchers, each kept in the phone's outbox with its photo, so the work goes on without
 * network. A tube well of a safe water project has its vouchers alone, read against its advances.
 * What the office sent back shows its reason and is sent again as a new one; what it verified,
 * and the whole once it is complete, reads as it stands.
 */
export function EvidenceFormPage() {
  const t = useTranslations('projects.evidence');
  const { projectId = '' } = useParams();
  const work = useEvidenceWork(projectId);
  return (
    <AccountPage title={() => t('title', work)}>
      {() => (
        <>
          <DocumentTitle title={t('title', work)} />
          <EvidenceView />
        </>
      )}
    </AccountPage>
  );
}

/** The refused photos of each record, by the server's id once it holds it, else the phone's. */
type Refused = ReadonlyMap<string, QueuedEvidence['photosRefused']>;

function EvidenceView() {
  const { projectId = '', applicationId = '' } = useParams();
  const t = useTranslations('projects.evidence');
  const online = useOnline();
  const td = useTranslations('distribution.today');
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const refresh = useRefresh(projectId, applicationId);
  const paid = usePaidApplications(projectId);
  const queued = useQueuedEvidence(applicationId);
  useEvidenceAfterSync(applicationId);
  const server = useQuery({
    queryKey: evidenceKey(applicationId),
    queryFn: () => readEvidence(applicationId),
    enabled: online,
    retry: false,
  });
  const work = useEvidenceWork(projectId);
  const tubeWell = work.work === 'tube_well';
  const back = <Link to={`/my-projects/${projectId}/evidence`}>{t('back', work)}</Link>;
  const summary = paid.data?.find((a) => a.id === applicationId);
  const looking = useMissingFamily(
    projectId,
    applicationId,
    online && paid.isSuccess && summary === undefined,
  );
  if (paid.isPending || queued.isPending || looking) return <Skeleton shape="card" />;
  if (!summary)
    return (
      <div className="evidence-page">
        {back}
        <Alert tone="info">{t('not_found', work)}</Alert>
      </div>
    );
  const evidence = server.data ?? null;
  const locked = evidence?.locked ?? summary.stage === 'verified';
  // what the server's answer holds is shown from it; a record just sent stays shown from the phone
  // until a fresh answer names it, so nothing looks unsent and invites a second placard
  const held = new Set([
    evidence?.placard?.activityId,
    ...(evidence?.returnedPlacards ?? []).map((p) => p.activityId),
    ...(evidence?.vouchers ?? []).map((v) => v.id),
  ]);
  const onPhone = (queued.data ?? []).filter((q) => !q.serverId || !held.has(q.serverId));
  const refused: Refused = new Map(
    (queued.data ?? [])
      .filter((q) => q.photosRefused.length > 0)
      .map((q) => [q.serverId ?? q.clientUuid, q.photosRefused]),
  );
  // the photo may have been taken again since the link was drawn
  const retake = params.get('retake');
  const retakable = [...refused.values()].some((photos) => photos.some((p) => p.id === retake));
  const leaveRetake = () =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        next.delete('retake');
        return next;
      },
      { replace: true },
    );
  const replace = async (photoId: string, coming: Promise<EvidencePhoto>) => {
    try {
      const store = await loadEvidenceStore();
      const done = await store.retakeEvidencePhoto(photoId, await coming);
      setNotice(
        done
          ? { tone: 'success', text: td('retaken') }
          : { tone: 'error', text: td('retake_gone') },
      );
    } catch {
      setNotice({ tone: 'error', text: t('save_failed') });
    }
    refresh();
  };
  return (
    <div className="evidence-page">
      {back}
      <h2 className="evidence-name">{summary.beneficiaryName ?? summary.appNo}</h2>
      {notice ? (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      {retake && !retakable && !locked ? (
        <Alert tone="error" onDismiss={leaveRetake}>
          {td('retake_gone')}
        </Alert>
      ) : null}
      {retake && retakable && !locked ? (
        <CameraCapture
          open
          label={t('retake_camera', { name: summary.beneficiaryName ?? summary.appNo ?? '' })}
          source="camera_or_gallery"
          onClose={leaveRetake}
          onCapture={(shot) => {
            leaveRetake();
            void replace(retake, fromCamera(shot));
          }}
          onGallery={(files) => {
            leaveRetake();
            if (files[0]) void replace(retake, fromGallery(files[0]));
          }}
        />
      ) : null}
      {!online && !locked && <Alert tone="info">{t('offline_note')}</Alert>}
      {tubeWell ? (
        <WellHead evidence={evidence} locked={locked} />
      ) : (
        <>
          <Head evidence={evidence} locked={locked} stage={summary.stage} />
          <PlacardCard
            projectId={projectId}
            summary={summary}
            evidence={evidence}
            onPhone={onPhone.filter((q) => q.kind === 'placard')}
            refused={refused}
            locked={locked}
          />
        </>
      )}
      <VouchersCard
        projectId={projectId}
        summary={summary}
        evidence={evidence}
        onPhone={onPhone.filter((q) => q.kind === 'voucher')}
        refused={refused}
        locked={locked}
      />
    </div>
  );
}

/** The payment, and the word on the evidence once it is sent, sent back or complete. */
function Head({
  evidence,
  locked,
  stage,
}: {
  evidence: ApplicationEvidence | null;
  locked: boolean;
  stage: string | null;
}) {
  const t = useTranslations('projects.evidence');
  const locale = useLocale() as Locale;
  const returned = [
    ...(evidence?.toResend.placard ? [t('returned_placard')] : []),
    ...(evidence?.toResend.vouchers
      ? [t('returned_vouchers', { count: formatCount(evidence.toResend.vouchers, locale) })]
      : []),
  ];
  return (
    <>
      {evidence?.paid ? (
        <Text tone="muted">
          {t('paid', {
            amount: taka(evidence.paid.amount, locale),
            date: formatDate(evidence.paid.paidOn),
          })}
        </Text>
      ) : null}
      {locked ? (
        <Alert tone="success">
          {t('locked')}
          {evidence?.completed
            ? ` ${t('completed_by', { name: evidence.completed.by.name, date: formatDate(evidence.completed.at) })}`
            : ''}
        </Alert>
      ) : returned.length ? (
        <Alert tone="warning">{t('returned_note', { items: returned.join(', ') })}</Alert>
      ) : stage === 'purchase' ? (
        <Alert tone="info">{t('sent_note')}</Alert>
      ) : null}
    </>
  );
}

/**
 * The head of a tube well's vouchers: the advances they stand against, and the word on them once
 * some came back or the work is complete.
 */
function WellHead({ evidence, locked }: { evidence: ApplicationEvidence | null; locked: boolean }) {
  const t = useTranslations('projects.evidence');
  const locale = useLocale() as Locale;
  const returned = evidence?.toResend.vouchers ?? 0;
  return (
    <>
      {evidence?.settlement ? (
        <Text tone="muted">
          {t('advance', { amount: taka(evidence.settlement.advances, locale) })}
        </Text>
      ) : null}
      {locked ? (
        <Alert tone="success">{t('locked')}</Alert>
      ) : returned ? (
        <Alert tone="warning">
          {t('returned_vouchers_note', { count: formatCount(returned, locale) })}
        </Alert>
      ) : (
        <Text tone="muted">{t('well_note')}</Text>
      )}
    </>
  );
}

/** The sync state of a record the phone holds. */
function QueuedState({ item }: { item: QueuedEvidence }) {
  const ta = useTranslations('applications.sync');
  const te = useTranslations('errors');
  const td = useTranslations('distribution.today');
  return (
    <>
      <StatusChip
        size="small"
        status={SYNC_STATUS[item.state]}
        label={item.state === 'synced' ? td('sent') : ta(item.state)}
      />
      {item.state === 'failed' ? (
        <Text tone="error" size="small">
          {failureReason(te, item.failureCode, null, ta('failed'))}
        </Text>
      ) : null}
    </>
  );
}

/** A photo the server did not take, with its reason and the way to take it again. */
function RefusedPhotos({
  photos,
  locked,
}: {
  photos: QueuedEvidence['photosRefused'] | undefined;
  locked: boolean;
}) {
  const t = useTranslations('projects.evidence');
  const ta = useTranslations('applications.sync');
  const te = useTranslations('errors');
  if (!photos?.length) return null;
  return (
    <>
      {photos.map((p) => (
        <div key={p.id} className="evidence-row">
          <Text tone="error" size="small">
            {t('photo_refused', { reason: failureReason(te, p.failureCode, null, ta('failed')) })}
          </Text>
          {locked ? null : (
            <LinkButton variant="text" startIcon="camera" to={`?retake=${p.id}`}>
              {t('photo_retake')}
            </LinkButton>
          )}
        </div>
      ))}
    </>
  );
}

/**
 * The photo of a form. The camera closes at the shutter while the photo is still made smaller, so
 * the save asks `ready` for the last photo taken and waits for it.
 */
function usePhoto() {
  const [photo, setPhoto] = useState<EvidencePhoto | null>(null);
  const last = useRef<Promise<EvidencePhoto | null>>(Promise.resolve(null));
  const take = (coming: Promise<EvidencePhoto>) => {
    const before = last.current;
    last.current = coming.then(
      (made) => {
        setPhoto(made);
        return made;
      },
      // a picture the phone could not read leaves the one before it, or none, as it was
      () => before,
    );
  };
  const clear = () => {
    last.current = Promise.resolve(null);
    setPhoto(null);
  };
  return { photo, take, clear, ready: () => last.current };
}

/** The photo the camera or the gallery gave, with the way to take it, and the camera itself. */
function PhotoTaker({
  photo,
  onTake,
  takeLabel,
  cameraLabel,
}: {
  photo: EvidencePhoto | null;
  onTake: (coming: Promise<EvidencePhoto>) => void;
  takeLabel: string;
  cameraLabel: string;
}) {
  const t = useTranslations('projects.evidence');
  const [open, setOpen] = useState(false);
  const captured = (shot: CapturedPhoto) => {
    setOpen(false);
    onTake(fromCamera(shot));
  };
  const chosen = (files: File[]) => {
    setOpen(false);
    if (files[0]) onTake(fromGallery(files[0]));
  };
  return (
    <div className="evidence-photo">
      {photo ? <Chip tone="success">{t('photo_taken')}</Chip> : null}
      <Button variant="secondary" startIcon="camera" onClick={() => setOpen(true)}>
        {photo ? t('retake') : takeLabel}
      </Button>
      {open && (
        <CameraCapture
          open
          label={cameraLabel}
          source="camera_or_gallery"
          onClose={() => setOpen(false)}
          onCapture={captured}
          onGallery={chosen}
        />
      )}
    </div>
  );
}

function useRefresh(projectId: string, applicationId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queuedKey(applicationId) });
    void queryClient.invalidateQueries({ queryKey: paidKey(projectId) });
    void queryClient.invalidateQueries({ queryKey: evidenceKey(applicationId) });
  };
}

function PlacardCard({
  projectId,
  summary,
  evidence,
  onPhone,
  refused,
  locked,
}: {
  projectId: string;
  summary: EvidenceApplication;
  evidence: ApplicationEvidence | null;
  onPhone: QueuedEvidence[];
  refused: Refused;
  locked: boolean;
}) {
  const t = useTranslations('projects.evidence');
  const has = Boolean(evidence?.placard) || onPhone.length > 0;
  // the last one sent back says what to put right, until another stands in its place
  const last = has ? undefined : evidence?.returnedPlacards.at(-1);
  return (
    <Card title={t('placard_title')} icon="camera">
      <div className="evidence-stack">
        {evidence?.placard ? (
          <>
            <div className="evidence-row">
              {refused.has(evidence.placard.activityId) ? (
                <>
                  <Text>{t('placard_photo_refused')}</Text>
                  <Chip tone={ITEM_TONE.rejected}>{t('photo_missing')}</Chip>
                </>
              ) : (
                <>
                  <Text>{t('placard_done')}</Text>
                  {evidence.placard.verified ? (
                    <Chip tone={ITEM_TONE.verified}>{t('voucher_status.verified')}</Chip>
                  ) : null}
                </>
              )}
            </div>
            {evidence.placard.comment ? <Text tone="muted">{evidence.placard.comment}</Text> : null}
            <RefusedPhotos photos={refused.get(evidence.placard.activityId)} locked={locked} />
          </>
        ) : null}
        {onPhone.map((q) => (
          <div key={q.clientUuid}>
            <div className="evidence-row">
              <Text>{q.state === 'synced' ? t('on_phone') : t('placard_saved')}</Text>
              <QueuedState item={q} />
            </div>
            <RefusedPhotos photos={q.photosRefused} locked={locked} />
          </div>
        ))}
        {last && !locked ? (
          <>
            <div className="evidence-row">
              <Text>{t('placard_sent', { date: formatDate(last.at) })}</Text>
              <Chip tone={ITEM_TONE.rejected}>{t('voucher_status.rejected')}</Chip>
            </div>
            <Text tone="error">{t('returned_reason', { reason: last.returned.reason })}</Text>
          </>
        ) : null}
        {!has && !locked ? <PlacardForm projectId={projectId} summary={summary} /> : null}
      </div>
    </Card>
  );
}

function PlacardForm({ projectId, summary }: { projectId: string; summary: EvidenceApplication }) {
  const t = useTranslations('projects.evidence');
  const refresh = useRefresh(projectId, summary.id);
  const { photo, take, ready } = usePhoto();
  const [error, setError] = useState<string | undefined>();
  const schema = useMemo(() => z.object({ comment: z.string().trim().max(500) }), []);
  const form = useForm<{ comment: string }>({
    resolver: useSchemaResolver(schema),
    defaultValues: { comment: '' },
  });
  const save = async ({ comment }: { comment: string }) => {
    const shot = await ready();
    if (!shot) return setError(t('photo_needed'));
    setError(undefined);
    try {
      const store = await loadEvidenceStore();
      await store.queuePlacard({ projectId, applicationId: summary.id, comment, photo: shot });
      refresh();
    } catch {
      setError(t('save_failed'));
    }
  };
  return (
    <Form form={form} onSubmit={save} label={t('placard_title')} {...(error ? { error } : {})}>
      <Text tone="muted">{t('placard_hint')}</Text>
      <PhotoTaker
        photo={photo}
        onTake={take}
        takeLabel={t('placard_take')}
        cameraLabel={t('placard_camera', { name: summary.beneficiaryName ?? '' })}
      />
      <FormTextField name="comment" label={t('comment')} rows={2} />
      <FormSubmitButton startIcon="upload">{t('placard_save')}</FormSubmitButton>
    </Form>
  );
}

function VouchersCard({
  projectId,
  summary,
  evidence,
  onPhone,
  refused,
  locked,
}: {
  projectId: string;
  summary: EvidenceApplication;
  evidence: ApplicationEvidence | null;
  onPhone: QueuedEvidence[];
  refused: Refused;
  locked: boolean;
}) {
  const t = useTranslations('projects.evidence');
  const locale = useLocale() as Locale;
  const vouchers = evidence?.vouchers ?? [];
  // a voucher whose photo the server did not take is not counted until its photo goes
  const withoutPhoto = vouchers.filter((v) => v.status !== 'rejected' && refused.has(v.id));
  const total = evidence
    ? fromPaisa(
        withoutPhoto.reduce((sum, v) => sum - toPaisa(v.amount), toPaisa(evidence.vouchersTotal)),
      )
    : null;
  return (
    <Card title={t('vouchers_title')} icon="money">
      <div className="evidence-stack">
        {vouchers.length === 0 && onPhone.length === 0 ? (
          <Text tone="muted">{t('vouchers_empty')}</Text>
        ) : null}
        {vouchers.map((v) => (
          <div key={v.id}>
            <div className="evidence-row">
              <Text>{taka(v.amount, locale)}</Text>
              {v.status === 'submitted' && refused.has(v.id) ? (
                <Chip tone={ITEM_TONE.rejected}>{t('photo_missing')}</Chip>
              ) : (
                <Chip tone={ITEM_TONE[v.status]}>{t(`voucher_status.${v.status}`)}</Chip>
              )}
            </div>
            {v.returned ? (
              <Text tone="error">{t('returned_reason', { reason: v.returned.reason })}</Text>
            ) : null}
            <RefusedPhotos photos={refused.get(v.id)} locked={locked} />
          </div>
        ))}
        {onPhone.map((q) => (
          <div key={q.clientUuid}>
            <div className="evidence-row">
              <Text>{taka(q.amount ?? '0', locale)}</Text>
              <QueuedState item={q} />
            </div>
            <RefusedPhotos photos={q.photosRefused} locked={locked} />
          </div>
        ))}
        {total !== null && vouchers.some((v) => v.status !== 'rejected') ? (
          <Text>
            <strong>{t('total', { amount: taka(total, locale) })}</strong>
          </Text>
        ) : null}
        {withoutPhoto.length ? (
          <Text tone="muted" size="small">
            {t('total_without_photo', { count: formatCount(withoutPhoto.length, locale) })}
          </Text>
        ) : null}
        {!locked ? <VoucherForm projectId={projectId} summary={summary} /> : null}
      </div>
    </Card>
  );
}

function VoucherForm({ projectId, summary }: { projectId: string; summary: EvidenceApplication }) {
  const t = useTranslations('projects.evidence');
  const refresh = useRefresh(projectId, summary.id);
  const { photo, take, clear, ready } = usePhoto();
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  const schema = useMemo(
    () =>
      z.object({
        amount: z
          .string()
          .trim()
          .refine((a) => isAmount(a) && toPaisa(a) > 0n, t('amount_invalid')),
      }),
    [t],
  );
  const form = useForm<{ amount: string }>({
    resolver: useSchemaResolver(schema),
    defaultValues: { amount: '' },
  });
  const save = async ({ amount }: { amount: string }) => {
    const shot = await ready();
    if (!shot) return setError(t('photo_needed'));
    setError(undefined);
    setSaved(false);
    try {
      const store = await loadEvidenceStore();
      await store.queueVoucher({ projectId, applicationId: summary.id, amount, photo: shot });
      form.reset({ amount: '' });
      clear();
      setSaved(true);
      refresh();
    } catch {
      setError(t('save_failed'));
    }
  };
  return (
    <Form form={form} onSubmit={save} label={t('voucher_add')} {...(error ? { error } : {})}>
      {saved ? <Alert tone="success">{t('voucher_saved')}</Alert> : null}
      <FormTextField
        name="amount"
        label={t('voucher_amount')}
        type="money"
        inputMode="decimal"
        normalize={amountOnly}
      />
      <PhotoTaker
        photo={photo}
        onTake={take}
        takeLabel={t('voucher_take')}
        cameraLabel={t('voucher_camera', { name: summary.beneficiaryName ?? '' })}
      />
      <FormSubmitButton startIcon="add">{t('voucher_add')}</FormSubmitButton>
    </Form>
  );
}
