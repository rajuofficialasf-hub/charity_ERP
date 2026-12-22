import {
  toEnglishDigits,
  VISIT_PHOTOS_MAX,
  visitRecommendation,
  type VisitRecommendation,
} from '@css/shared';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { APPLICATION_KIND_LIST } from '@css/shared/projects';
import type { OutboxState } from '@css/shared/sync';
import {
  Alert,
  Card,
  DescriptionList,
  Form,
  FormSubmitButton,
  FormTextField,
  RadioGroup,
  Skeleton,
  StatusChip,
  type StatusKey,
  Text,
} from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { useOnline } from '../../components/shell/use-online';
import { useSchemaResolver } from '../../lib/form-schema';
import type { QueuedVisit } from '../../offline/visits-store';
import { useReferenceName } from '../expenses/expenses-api';
import { TakenPhotos, useTakenPhotos } from '../photos/TakenPhotos';
import { failureReason } from '../sync/failure-reason';
import {
  loadVisitsStore,
  projectVisitsKey,
  queuedVisitsKey,
  useQueuedVisits,
  useVisitSet,
} from './visits-api';
import { type VisitApplication, visitDue, visitState } from './visit-state';
import './visits.css';

const SYNC_STATUS: Record<OutboxState, StatusKey> = {
  pending: 'sync_pending',
  syncing: 'sync_syncing',
  synced: 'sync_synced',
  failed: 'sync_failed',
};

/** The number typed in a field, or none while it is empty or no whole number. */
const numberOf = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

/** What a visit asks: the recommendation, what was found and, with an approval, the saplings. */
const visitSchema = z
  .object({
    recommendation: visitRecommendation,
    comment: z.string().trim().min(1).max(2000),
    units: z.string(),
  })
  .superRefine((v, ctx) => {
    const units = numberOf(v.units);
    if (v.recommendation === 'approve' && (units === null || units < 1 || units > 100_000))
      ctx.addIssue({ code: 'custom', path: ['units'], message: 'validation.saplings_range' });
  });
type VisitFields = z.infer<typeof visitSchema>;

/**
 * The field visit of one tree planting application on the volunteer's phone: the place to find,
 * the office's reason when it asked for another visit, and the visit itself with its photos, kept
 * in the phone's outbox so it is made on the site without network. Where the volunteer holds the
 * direct decision, the visit approves or rejects the application once its photos are in.
 */
export function VisitFormPage() {
  const t = useTranslations('projects.visits');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <VisitView />
        </>
      )}
    </AccountPage>
  );
}

function VisitView() {
  const { projectId = '', applicationId = '' } = useParams();
  const t = useTranslations('projects.visits');
  const online = useOnline();
  const set = useVisitSet(projectId);
  const queued = useQueuedVisits(applicationId);
  const back = <Link to={`/my-projects/${projectId}/visits`}>{t('back')}</Link>;
  if (set.isPending || queued.isPending) return <Skeleton shape="card" />;
  const application = set.data?.applications.find((a) => a.applicationId === applicationId);
  if (!application)
    return (
      <div className="visits-page">
        {back}
        <Alert tone="info">{t('not_found')}</Alert>
      </div>
    );
  const onPhone = queued.data ?? [];
  const state = visitState(application, onPhone);
  return (
    <div className="visits-page">
      {back}
      <h2 className="visits-name">{application.beneficiaryName ?? application.appNo}</h2>
      <Facts application={application} />
      {application.revisitComment && state === 'revisit' ? (
        <Alert tone="warning" title={t('revisit_title')}>
          {application.revisitComment}
        </Alert>
      ) : null}
      {onPhone.map((q) => (
        <QueuedRow key={q.clientUuid} item={q} />
      ))}
      {state === 'visited' ? <Alert tone="success">{t('visited_note')}</Alert> : null}
      {visitDue(state) ? (
        <>
          {!online && <Alert tone="info">{t('offline_note')}</Alert>}
          <VisitFormCard
            projectId={projectId}
            application={application}
            photoSource={set.data!.photoSource}
          />
        </>
      ) : null}
    </div>
  );
}

/** What finding the place and judging the request need. */
function Facts({ application: a }: { application: VisitApplication }) {
  const t = useTranslations('projects.visits');
  const locale = useLocale() as Locale;
  const kindName = useReferenceName(APPLICATION_KIND_LIST);
  const items = [
    ...(a.appNo ? [{ label: t('fact.app_no'), value: a.appNo }] : []),
    ...(a.kindCode ? [{ label: t('fact.kind'), value: kindName(a.kindCode) }] : []),
    ...(a.village ? [{ label: t('fact.village'), value: a.village }] : []),
    ...(a.mobile ? [{ label: t('fact.mobile'), value: a.mobile }] : []),
    ...(a.requestedUnits !== null
      ? [{ label: t('fact.asked'), value: formatCount(a.requestedUnits, locale) }]
      : []),
  ];
  return (
    <Card>
      <DescriptionList items={items} />
    </Card>
  );
}

/** A visit the phone holds, with where its sending stands. */
function QueuedRow({ item }: { item: QueuedVisit }) {
  const t = useTranslations('projects.visits');
  const ta = useTranslations('applications.sync');
  const te = useTranslations('errors');
  const td = useTranslations('distribution.today');
  return (
    <Card>
      <div className="visits-stack">
        <div className="visits-row">
          <Text>{t(`recommendation.${item.recommendation}`)}</Text>
          <StatusChip
            size="small"
            status={SYNC_STATUS[item.state]}
            label={item.state === 'synced' ? td('sent') : ta(item.state)}
          />
        </div>
        {item.state === 'pending' ? <Text tone="muted">{t('saved')}</Text> : null}
        {item.state === 'failed' ? (
          <Text tone="error" size="small">
            {failureReason(te, item.failureCode, null, ta('failed'))}
          </Text>
        ) : null}
      </div>
    </Card>
  );
}

function VisitFormCard({
  projectId,
  application,
  photoSource,
}: {
  projectId: string;
  application: VisitApplication;
  photoSource: 'camera_only' | 'camera_or_gallery';
}) {
  const t = useTranslations('projects.visits');
  const queryClient = useQueryClient();
  const taken = useTakenPhotos(VISIT_PHOTOS_MAX);
  const [photoError, setPhotoError] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const form = useForm<VisitFields>({
    resolver: useSchemaResolver(visitSchema),
    defaultValues: {
      recommendation: undefined,
      comment: '',
      units: application.requestedUnits === null ? '' : String(application.requestedUnits),
    },
  });
  const recommendation = useWatch({ control: form.control, name: 'recommendation' });
  const options = useMemo(
    () =>
      visitRecommendation.options.map((value) => ({
        value,
        label: t(`recommendation.${value}`),
      })),
    [t],
  );
  // the volunteer's visit decides by itself where the direct decision is theirs; another visit
  // asked of themselves is always a recommendation
  const send =
    application.decides && recommendation === 'approve'
      ? t('send.approve')
      : application.decides && recommendation === 'reject'
        ? t('send.reject')
        : t('send.recommend');
  const save = async ({ recommendation, comment, units }: VisitFields) => {
    if (taken.preparing) return;
    if (taken.photos.length === 0) return setPhotoError(t('photo_needed'));
    setPhotoError(undefined);
    setError(undefined);
    try {
      const store = await loadVisitsStore();
      await store.queueVisit({
        projectId,
        applicationId: application.applicationId,
        comment: comment.trim(),
        recommendation,
        ...(recommendation === 'approve' ? { recommendedUnits: Number(units) } : {}),
        photos: taken.photos,
      });
      void queryClient.invalidateQueries({ queryKey: queuedVisitsKey(application.applicationId) });
      void queryClient.invalidateQueries({ queryKey: projectVisitsKey(projectId) });
    } catch {
      setError(t('save_failed'));
    }
  };
  return (
    <Card title={t('form_title')} icon="map-pin">
      <Form form={form} onSubmit={save} label={t('form_title')} {...(error ? { error } : {})}>
        <Controller
          control={form.control}
          name="recommendation"
          render={({ field, fieldState }) => (
            <RadioGroup
              label={t('question')}
              required
              options={options}
              value={field.value ?? null}
              onChange={(value) => field.onChange(value as VisitRecommendation)}
              {...(fieldState.error ? { error: t('recommendation_needed') } : {})}
            />
          )}
        />
        {recommendation === 'approve' ? (
          <FormTextField
            name="units"
            label={t('units')}
            hint={t('units_hint')}
            required
            inputMode="numeric"
            maxLength={6}
            normalize={digitsOnly}
          />
        ) : null}
        <FormTextField
          name="comment"
          rows={4}
          label={t('comment')}
          hint={t('comment_hint')}
          maxLength={2000}
          required
        />
        <TakenPhotos
          taken={taken}
          source={photoSource}
          cameraTitle={t('camera', { name: application.beneficiaryName ?? '' })}
          hint={t('photo_hint')}
          error={photoError}
        />
        {application.decides ? <Text tone="muted">{t('decides_note')}</Text> : null}
        <FormSubmitButton startIcon="send">{send}</FormSubmitButton>
      </Form>
    </Card>
  );
}
