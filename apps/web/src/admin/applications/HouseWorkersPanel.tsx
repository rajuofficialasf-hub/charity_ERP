import { formatDate } from '@css/shared/format';
import { HOUSE_WORKER_KINDS } from '@css/shared/construction';
import { Alert, Button, Card, DescriptionList, Text } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { housesKey } from '../projects/construction/construction-api';
import { WorkersDialog } from '../projects/construction/WorkersDialog';
import { APPLICATIONS_KEY, type OfficeApplication } from './applications-api';

/** The states in which a missing person holds the work up. */
const WAITS_FOR_PEOPLE: ReadonlySet<string> = new Set(['approved', 'implementation']);

/**
 * The two people of an approved house on its review page: the paid volunteer who writes its
 * progress and the family's Local দায়ী, each since when or still missing. The work waits for
 * both. An official who may assign volunteers in the house's area gives or changes them.
 */
export function HouseWorkersPanel({
  application: a,
  etag,
  onAssigned,
}: {
  application: OfficeApplication;
  etag: string;
  onAssigned: () => Promise<unknown>;
}) {
  const t = useTranslations('construction');
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const [choosing, setChoosing] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  if (!a.isHouse) return null;
  const people = { paid_volunteer: a.paidVolunteer ?? null, local_daee: a.daee ?? null };
  return (
    <Card
      title={t('people.title')}
      headingLevel={2}
      action={
        a.mayAssignWorkers ? (
          <Button variant="secondary" size="small" onClick={() => setChoosing(true)}>
            {t('office.assign')}
          </Button>
        ) : null
      }
    >
      {refusal ? (
        <Alert tone="error" onDismiss={() => setRefusal(undefined)}>
          {refusal}
        </Alert>
      ) : null}
      <DescriptionList
        items={HOUSE_WORKER_KINDS.map((kind) => {
          const person = kind === 'paid_volunteer' ? people.paid_volunteer : people.local_daee;
          return {
            id: kind,
            label: t(`office.column.${kind}`),
            value: person ? (
              `${person.name} (${t('people.since', { date: formatDate(person.since) })})`
            ) : (
              <Text tone="muted">{t(`people.missing.${kind}`)}</Text>
            ),
          };
        })}
      />
      {!WAITS_FOR_PEOPLE.has(a.status) || (people.paid_volunteer && people.local_daee) ? null : (
        <Text tone="muted">{t('people.before_start')}</Text>
      )}
      {choosing ? (
        <WorkersDialog
          projectId={a.projectId}
          houses={[{ id: a.id, etag }]}
          current={{
            paid_volunteer: people.paid_volunteer?.userId,
            local_daee: people.local_daee?.userId,
          }}
          onClose={() => setChoosing(false)}
          onDone={({ refused }) => {
            setChoosing(false);
            void queryClient.invalidateQueries({ queryKey: housesKey(a.projectId) });
            if (!refused.length) {
              void onAssigned();
              return;
            }
            // the house may have changed since it was read: the next try starts from what it is now
            void queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
            const code = refused[0]?.code;
            setRefusal(code && te.has(code as never) ? te(code as never) : tc('state.error.text'));
          }}
        />
      ) : null}
    </Card>
  );
}
