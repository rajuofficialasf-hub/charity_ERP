import type { HouseWorkerKind } from '@css/shared/construction';
import { formatDate } from '@css/shared/format';
import { Alert, Button, Card, DescriptionList, Text } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { housesKey } from '../projects/construction/construction-api';
import { WorkersDialog } from '../projects/construction/WorkersDialog';
import { workOfRecord } from '../projects/construction/work-kind';
import { APPLICATIONS_KEY, type OfficeApplication } from './applications-api';

/** The states in which a missing person holds the work up. */
const WAITS_FOR_PEOPLE: ReadonlySet<string> = new Set(['approved', 'implementation']);

/**
 * The people of approved stage by stage work on its review page, each since when or still
 * missing: a house's paid volunteer who writes its progress and the family's Local দায়ী, for whom
 * the work waits; a tube well's paid volunteer, whom its work does not wait for. An official who
 * may assign volunteers in the area gives or changes them.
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
  const work = workOfRecord(a);
  if (!work) return null;
  const w = { work: work.kind };
  const people = { paid_volunteer: a.paidVolunteer ?? null, local_daee: a.daee ?? null };
  const personOf = (kind: HouseWorkerKind) =>
    kind === 'paid_volunteer' ? people.paid_volunteer : people.local_daee;
  const waiting = work.staged.needs.some((kind) => !personOf(kind));
  return (
    <Card
      title={t('people.title', w)}
      headingLevel={2}
      action={
        a.mayAssignWorkers ? (
          <Button variant="secondary" size="small" onClick={() => setChoosing(true)}>
            {t('office.assign', w)}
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
        items={work.staged.gives.map((kind) => {
          const person = personOf(kind);
          return {
            id: kind,
            label: t(`office.column.${kind}`),
            value: person ? (
              `${person.name} (${t('people.since', { date: formatDate(person.since) })})`
            ) : (
              <Text tone="muted">{t(`people.missing.${kind}`, w)}</Text>
            ),
          };
        })}
      />
      {!WAITS_FOR_PEOPLE.has(a.status) || !waiting ? null : (
        <Text tone="muted">{t('people.before_start')}</Text>
      )}
      {choosing ? (
        <WorkersDialog
          work={work}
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
