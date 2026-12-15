import { formatDate } from '@css/shared/format';
import { Button, Card, Text } from '@/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import type { OfficeApplication } from './applications-api';
import { DaeeDialog } from './DaeeDialog';

/**
 * The family's Local দায়ী on the review page of an approved self-reliance application: who
 * teaches the family and since when. An official whose দায়ী duty reaches the application gives
 * the first one, which starts the dawah classes, or a later one in the earlier one's place.
 */
export function DaeePanel({
  application: a,
  etag,
  onAssigned,
}: {
  application: OfficeApplication;
  etag: string;
  onAssigned: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.daee');
  const [choosing, setChoosing] = useState(false);
  const daee = a.daee ?? null;
  // a house is given its দায়ী together with its paid volunteer, in the panel of its people
  if (a.isHouse || (!daee && !a.mayAssignDaee)) return null;
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        a.mayAssignDaee ? (
          <Button variant="secondary" size="small" onClick={() => setChoosing(true)}>
            {daee ? t('change') : t('assign')}
          </Button>
        ) : null
      }
    >
      {daee ? (
        <>
          <Text>{daee.name}</Text>
          <Text tone="muted">{t('since', { date: formatDate(daee.since) })}</Text>
        </>
      ) : (
        <Text tone="muted">{t('none')}</Text>
      )}
      {choosing ? (
        <DaeeDialog
          application={a}
          etag={etag}
          current={daee?.userId ?? null}
          onClose={() => setChoosing(false)}
          onDone={() => {
            setChoosing(false);
            void onAssigned();
          }}
        />
      ) : null}
    </Card>
  );
}
