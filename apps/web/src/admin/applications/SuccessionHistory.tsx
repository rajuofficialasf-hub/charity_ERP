import { formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Disclosure, Stack, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import type { HouseProgress } from '../../features/construction/progress-api';

type Succession = HouseProgress['successions'][number];

/**
 * The decision that stands on a house whose owner died or moved away, with who took it and why,
 * and the earlier ones folded under it.
 */
export function SuccessionHistory({ successions }: { successions: Succession[] }) {
  const t = useTranslations('construction.succession');
  const [standing, ...earlier] = successions;
  if (!standing) return null;
  return (
    <Stack gap={1}>
      <Alert tone={standing.outcome === 'not_built' ? 'warning' : 'info'}>
        <Decision decision={standing} />
      </Alert>
      {earlier.length ? (
        <Disclosure title={t('earlier')} headingLevel={3}>
          <Stack gap={2}>
            {earlier.map((d) => (
              <Decision key={d.id} decision={d} />
            ))}
          </Stack>
        </Disclosure>
      ) : null}
    </Stack>
  );
}

function Decision({ decision: d }: { decision: Succession }) {
  const t = useTranslations('construction.succession');
  const tp = useTranslations('construction.progress');
  const locale = useLocale() as Locale;
  const who = d.receiver
    ? d.receiver.relationship
      ? t('person', {
          name: d.receiver.name,
          relationship: localized(d.receiver.relationship, locale),
        })
      : d.receiver.name
    : '';
  const day = formatDate(d.at);
  return (
    <Stack gap={1}>
      <Text>
        {t(`said.${d.status}`)}{' '}
        {d.receiver ? t('said.family_member', { who }) : t('said.not_built')}
      </Text>
      {d.reason ? <Text>{tp('reason', { reason: d.reason })}</Text> : null}
      <Text tone="muted">{d.by ? tp('by', { date: day, name: d.by.name }) : day}</Text>
    </Stack>
  );
}
