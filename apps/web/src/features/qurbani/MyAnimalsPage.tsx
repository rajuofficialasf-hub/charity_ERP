import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Card, Chip, EmptyState, LinkButton, Skeleton, Text } from '@/ui';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import type { AnimalOnPhone } from '../../api/schemas/sync';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import type { AnimalSlot } from '../../offline/animals-store';
import { spotName } from './animal-name';
import { useAnimalSet, useAnimalSlots } from './qurbani-api';
import './qurbani.css';

/**
 * The Qurbani animals given to the volunteer on a session, as the phone holds them: each with its
 * number, shares and spot, how many of its three photos are still to take, and the way to take
 * them, also without network. Nothing of the donors is on the phone.
 */
export function MyAnimalsPage() {
  const t = useTranslations('projects.animals');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <AnimalList />
        </>
      )}
    </AccountPage>
  );
}

function AnimalList() {
  const { projectId = '' } = useParams();
  const t = useTranslations('projects.animals');
  const tm = useTranslations('projects.mine');
  const set = useAnimalSet(projectId);
  const animals = set.data?.animals;
  const slots = useAnimalSlots(projectId, set.isPending ? undefined : (animals ?? []));
  if (set.isPending || slots.isPending) return <Skeleton shape="card" />;
  return (
    <div className="animals-page">
      <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>
      <Text tone="muted">{t('intro')}</Text>
      {!animals?.length ? (
        <EmptyState icon="folder" title={t('empty')} />
      ) : (
        animals.map((a) => (
          <AnimalCard
            key={a.animalId}
            projectId={projectId}
            animal={a}
            slots={slots.data?.get(a.animalId) ?? []}
          />
        ))
      )}
    </div>
  );
}

function AnimalCard({
  projectId,
  animal: a,
  slots,
}: {
  projectId: string;
  animal: AnimalOnPhone;
  slots: readonly AnimalSlot[];
}) {
  const t = useTranslations('projects.animals');
  const locale = useLocale() as Locale;
  const left = slots.filter((s) => s.state !== 'sent').length;
  const sent = slots.length - left;
  const place = spotName(a.spot, locale);
  return (
    <Card
      title={t(`name.${a.type}`, { number: a.number })}
      icon="camera"
      action={
        <Chip tone={left ? 'warning' : 'success'}>
          {left
            ? t('left_count', { count: formatCount(left, locale) })
            : t('sent_count', { count: formatCount(sent, locale) })}
        </Chip>
      }
    >
      <div className="animals-stack">
        {a.type === 'cow' ? (
          <Text>
            {t('shares', {
              taken: formatCount(a.taken, locale),
              total: formatCount(a.totalShares, locale),
            })}
          </Text>
        ) : null}
        {place ? <Text tone="muted">{t('spot', { place })}</Text> : null}
        <LinkButton
          variant={left && !a.photosSent ? 'primary' : 'secondary'}
          to={`/my-projects/${projectId}/animals/${a.animalId}`}
        >
          {left && !a.photosSent ? t('open') : t('read')}
        </LinkButton>
      </div>
    </Card>
  );
}
