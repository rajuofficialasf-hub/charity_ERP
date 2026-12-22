import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useAuth } from '../../lib/auth';
import { PhotoRow } from '../../features/photos/PhotoRow';
import { type ApplicationVisit, countsUnits, type OfficeApplication } from './applications-api';
import { RevisitDialog } from './RevisitDialog';
import { VisitDialog, VisitPhotosDialog } from './VisitDialog';

const TONE = { approve: 'success', reject: 'error', revisit: 'warning' } as const;

/**
 * The field visits of an application on the review page, for the office: who went and when,
 * their recommendation (on tree planting with the saplings it recommends), what they found and the
 * photos. An official the visit permission reaches records a visit while the application waits for
 * its review, and adds photos to a visit of their own. On tree planting an official of the final
 * approval asks for another visit, which every approval then waits for.
 */
export function VisitsPanel({
  application: a,
  etag,
  onRecorded,
  onChanged,
  onAsked,
}: {
  application: OfficeApplication;
  etag: string;
  /** A new visit is in. */
  onRecorded: () => Promise<unknown>;
  /** Photos of a visit are in. */
  onChanged: () => Promise<unknown>;
  /** Another visit was asked. */
  onAsked: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit');
  const locale = useLocale() as Locale;
  const me = useAuth().me?.id;
  const [recording, setRecording] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const visits = a.visits;
  if (!visits || (!visits.length && !a.mayVisit && !a.mayAskRevisit)) return null;
  const saplings = countsUnits(a);
  const actions =
    a.mayVisit || a.mayAskRevisit ? (
      <Stack direction="row" gap={1} wrap>
        {a.mayAskRevisit ? (
          <Button variant="secondary" size="small" onClick={() => setAsking(true)}>
            {t('revisit.action')}
          </Button>
        ) : null}
        {a.mayVisit ? (
          <Button variant="secondary" size="small" onClick={() => setRecording(true)}>
            {t('record')}
          </Button>
        ) : null}
      </Stack>
    ) : null;
  return (
    <Card title={t('title')} headingLevel={2} action={actions}>
      <Stack gap={3}>
        {a.revisit ? (
          <Alert tone="warning" title={t('revisit.asked')}>
            <Stack gap={1}>
              <Text>
                {t('revisit.by', {
                  name: a.revisit.requestedBy.name,
                  date: formatDate(a.revisit.requestedAt),
                })}
              </Text>
              <Text>{a.revisit.comment}</Text>
              {a.visitRecorded === false ? <Text>{t('revisit.waits')}</Text> : null}
            </Stack>
          </Alert>
        ) : null}
        {visits.length ? (
          visits.map((v) => (
            <VisitRow
              key={v.id}
              visit={v}
              by={t('by', { name: v.visitedBy.name, date: formatDate(v.visitedOn) })}
              units={
                v.recommendedUnits
                  ? t('units', { count: formatCount(v.recommendedUnits, locale) })
                  : null
              }
              onAddPhotos={
                a.mayVisit && v.visitedBy.id === me ? () => setAdding(v.activityId) : undefined
              }
            />
          ))
        ) : (
          <Text tone="muted">{t('none')}</Text>
        )}
      </Stack>
      {recording ? (
        <VisitDialog
          applicationId={a.id}
          countsUnits={saplings}
          onClose={() => setRecording(false)}
          onRecorded={onRecorded}
        />
      ) : null}
      {adding ? (
        <VisitPhotosDialog activityId={adding} onClose={() => setAdding(null)} onSent={onChanged} />
      ) : null}
      {asking ? (
        <RevisitDialog
          applicationId={a.id}
          etag={etag}
          onClose={() => setAsking(false)}
          onAsked={async () => {
            setAsking(false);
            await onAsked();
          }}
        />
      ) : null}
    </Card>
  );
}

function VisitRow({
  visit: v,
  by,
  units,
  onAddPhotos,
}: {
  visit: ApplicationVisit;
  by: string;
  /** On tree planting, the saplings the visit recommends, in words. */
  units: string | null;
  onAddPhotos?: () => void;
}) {
  const t = useTranslations('applications.office.visit');
  return (
    <section aria-label={by}>
      <Stack gap={1}>
        <Stack direction="row" gap={1} wrap align="center">
          <Text>{by}</Text>
          <Chip tone={TONE[v.recommendation]} size="small">
            {t(`recommendation.${v.recommendation}`)}
          </Chip>
          {units ? <Text>{units}</Text> : null}
        </Stack>
        <Text>{v.comment}</Text>
        {v.photos.length ? (
          <PhotoRow
            photos={v.photos.map((fileId, i) => ({ fileId, alt: t('photo', { number: i + 1 }) }))}
            title={by}
          />
        ) : (
          <Text tone="muted">{t('no_photos')}</Text>
        )}
        {onAddPhotos ? (
          <div>
            <Button variant="text" size="small" startIcon="camera" onClick={onAddPhotos}>
              {t('add_photos')}
            </Button>
          </div>
        ) : null}
      </Stack>
    </section>
  );
}
