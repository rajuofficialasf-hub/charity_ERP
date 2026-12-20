import { formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Chip, DescriptionList } from '@/ui';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { NoDocumentChip } from '../../components/PersonMarks';
import { stateLabel, stateTone } from '../../features/applications/status';
import type { OfficeApplication } from './applications-api';
import { MediaBadge } from './MediaBadge';

/** The state of an application and its marks, as the head of its record shows them. */
export function ApplicationMarks({ application: a }: { application: OfficeApplication }) {
  const ts = useTranslations('applications.status');
  return (
    <>
      <Chip tone={stateTone(a.status)}>{stateLabel(ts, a.status)}</Chip>
      {a.hasDocument === false ? <NoDocumentChip /> : null}
      {a.media ? <MediaBadge media={a.media} /> : null}
    </>
  );
}

/**
 * What the record says of an application beside its answers: who receives the house, what the
 * Media Team answered, when it was sent and taken, and the office's last reason and message.
 * `lead` comes first: what the list's row says and the record does not.
 */
export function ApplicationFacts({
  application: a,
  lead = [],
}: {
  application: OfficeApplication;
  lead?: readonly { label: string; value: ReactNode }[];
}) {
  const t = useTranslations('applications.office');
  const tm = useTranslations('media');
  const th = useTranslations('construction.progress');
  const tsu = useTranslations('construction.succession');
  const locale = useLocale() as Locale;
  return (
    <DescriptionList
      items={[
        ...lead,
        ...(a.houseReceiver
          ? [
              {
                label: th('receiver'),
                value: a.houseReceiver.relationship
                  ? tsu('person', {
                      name: a.houseReceiver.name,
                      relationship: localized(a.houseReceiver.relationship, locale),
                    })
                  : a.houseReceiver.name,
              },
            ]
          : []),
        ...(a.media?.state === 'sent_back' || a.media?.state === 'rejected'
          ? [
              {
                label: tm('title'),
                value: tm('referral.returned', { comment: a.media.decisionComment ?? '' }),
              },
            ]
          : []),
        ...(a.submittedAt
          ? [{ label: t('column.submitted'), value: formatDateTime(a.submittedAt, locale) }]
          : []),
        ...(a.clientCreatedAt
          ? [
              {
                // a public entry was filled on the visitor's own device, through the link
                label: t(
                  a.flags.includes('public_entry') ? 'column.link_time' : 'column.device_time',
                ),
                value: formatDateTime(a.clientCreatedAt, locale),
              },
            ]
          : []),
        ...(a.decisionComment ? [{ label: t('decision.reason'), value: a.decisionComment }] : []),
        ...(a.rejectionMessage
          ? [{ label: t('decision.message'), value: a.rejectionMessage }]
          : []),
      ]}
    />
  );
}
