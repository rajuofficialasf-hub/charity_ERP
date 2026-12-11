import { formatDate } from '@css/shared/format';
import { Button, Card, Chip, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { useAuth } from '../../lib/auth';
import { FileImage } from '../../components/FileImage';
import type { ApplicationVisit, OfficeApplication } from './applications-api';
import { VisitDialog, VisitPhotosDialog } from './VisitDialog';

const TONE = { approve: 'success', reject: 'error', revisit: 'warning' } as const;

/**
 * The field visits of an application on the review page, for the office: who went and when,
 * their recommendation, what they found and the photos. An official the visit permission reaches
 * records a visit while the application is reviewed, and adds photos to a visit of their own.
 */
export function VisitsPanel({
  application: a,
  onRecorded,
  onChanged,
}: {
  application: OfficeApplication;
  /** A new visit is in. */
  onRecorded: () => Promise<unknown>;
  /** Photos of a visit are in. */
  onChanged: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.visit');
  const me = useAuth().me?.id;
  const [recording, setRecording] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const visits = a.visits;
  if (!visits || (!visits.length && !a.mayVisit)) return null;
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        a.mayVisit ? (
          <Button variant="secondary" size="small" onClick={() => setRecording(true)}>
            {t('record')}
          </Button>
        ) : null
      }
    >
      {visits.length ? (
        <Stack gap={3}>
          {visits.map((v) => (
            <VisitRow
              key={v.id}
              visit={v}
              by={t('by', { name: v.visitedBy.name, date: formatDate(v.visitedOn) })}
              onAddPhotos={
                a.mayVisit && v.visitedBy.id === me ? () => setAdding(v.activityId) : undefined
              }
            />
          ))}
        </Stack>
      ) : (
        <Text tone="muted">{t('none')}</Text>
      )}
      {recording ? (
        <VisitDialog
          applicationId={a.id}
          onClose={() => setRecording(false)}
          onRecorded={onRecorded}
        />
      ) : null}
      {adding ? (
        <VisitPhotosDialog activityId={adding} onClose={() => setAdding(null)} onSent={onChanged} />
      ) : null}
    </Card>
  );
}

function VisitRow({
  visit: v,
  by,
  onAddPhotos,
}: {
  visit: ApplicationVisit;
  by: string;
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
        </Stack>
        <Text>{v.comment}</Text>
        {v.photos.length ? (
          <div className="admin-visit-photos">
            {v.photos.map((id, i) => (
              <FileImage key={id} fileId={id} alt={t('photo', { number: i + 1 })} />
            ))}
          </div>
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
