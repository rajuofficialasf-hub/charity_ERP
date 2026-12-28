import { Button, Card, LinkButton } from '@/ui';
import { useTranslations } from 'use-intl';
import type { OverviewRefusedPhoto } from '../../offline/applications-store';

/**
 * The photos the office refused: each with the person it is about, the reason, and what the
 * person may do, take it again (a row's own photo, on today's distribution) or let it go.
 */
export function RefusedPhotos({
  photos,
  reasonOf,
  onDrop,
}: {
  photos: readonly OverviewRefusedPhoto[];
  reasonOf: (code: string | null) => string;
  onDrop: (photo: OverviewRefusedPhoto) => void;
}) {
  const t = useTranslations('sync.centre');
  const ta = useTranslations('projects.animals');
  return (
    <section className="sync-group" aria-labelledby="sync-refused-photos">
      <h2 id="sync-refused-photos">{t('refused.title')}</h2>
      <p>{t('refused.hint')}</p>
      <ul className="sync-list">
        {photos.map((photo) => (
          <li key={photo.id}>
            <Card
              title={
                photo.animal
                  ? ta(`name.${photo.animal.type}`, { number: photo.animal.number })
                  : photo.wholeProject
                    ? t('whole_project')
                    : (photo.beneficiaryName ?? t('unnamed'))
              }
              headingLevel={3}
            >
              <div className="sync-record">
                <p className="sync-record-reason">{reasonOf(photo.failureCode)}</p>
                <div className="sync-record-actions">
                  {photo.retakeHref && (
                    <LinkButton variant="primary" to={photo.retakeHref}>
                      {t('refused.retake')}
                    </LinkButton>
                  )}
                  <Button size="small" variant="text" onClick={() => onDrop(photo)}>
                    {t('refused.drop')}
                  </Button>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
