import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { photosGone } from '@css/shared/qurbani';
import { Button, DescriptionList, Dialog, Stack, Text } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import { spotName } from '../../../features/qurbani/animal-name';
import type { Animal } from './qurbani-api';
import { PhotosReview } from './PhotosReview';

/**
 * One animal of a Qurbani session: its shares by donor, its volunteer with the mobile, its spot
 * and step, its three photos as the office checks them, and the cancel of its allocation until
 * the photos went to its donors.
 */
export function AnimalDetail({
  animal,
  mayDeallocate,
  mayReplace,
  onClose,
  onDeallocate,
  onChanged,
}: {
  animal: Animal;
  mayDeallocate: boolean;
  mayReplace: boolean;
  onClose: () => void;
  onDeallocate: (animal: Animal) => void;
  onChanged: () => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const ta = useTranslations('admin.projects.qurbani.animals');
  const tc = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const count = (n: number) => formatCount(n, locale);
  const name = t(`animal.${animal.type}`, { number: animal.number });
  const deallocate = mayDeallocate && animal.volunteer !== null && !photosGone(animal.state);

  return (
    <Dialog
      title={name}
      size="large"
      open
      onClose={onClose}
      fullScreenOnPhone
      actions={
        <Stack direction="row" gap={1} wrap>
          {deallocate ? (
            <Button variant="secondary" onClick={() => onDeallocate(animal)}>
              {ta('deallocate')}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            {tc('close')}
          </Button>
        </Stack>
      }
    >
      <Stack gap={3}>
        <DescriptionList
          items={[
            { label: ta('column.state'), value: ta(`state.${animal.state}`) },
            {
              label: ta('column.shares'),
              value: animal.full
                ? ta('taken', { taken: count(animal.taken), total: count(animal.totalShares) })
                : `${ta('taken', { taken: count(animal.taken), total: count(animal.totalShares) })} · ${ta('free', { count: count(animal.free) })}`,
            },
            {
              label: ta('column.volunteer'),
              value: animal.volunteer
                ? [animal.volunteer.name, animal.volunteer.mobile].filter(Boolean).join(' · ')
                : ta('no_volunteer'),
            },
            { label: ta('column.spot'), value: spotName(animal.spot, locale) ?? ta('no_spot') },
          ]}
        />
        <section aria-label={ta('donors_title')}>
          <h3 className="admin-group-title">{ta('donors_title')}</h3>
          {animal.shares.length ? (
            <ul className="admin-plain-list">
              {animal.shares.map((s) => (
                <li key={s.donorId}>
                  {ta('donor_shares', { name: s.name, count: count(s.shares) })}
                </li>
              ))}
            </ul>
          ) : (
            <Text tone="muted">{ta('no_donors')}</Text>
          )}
        </section>
        {animal.volunteer ? (
          <section aria-label={ta('photos_title')}>
            <h3 className="admin-group-title">{ta('photos_title')}</h3>
            <PhotosReview animal={animal} mayReplace={mayReplace} onChanged={onChanged} />
          </section>
        ) : null}
      </Stack>
    </Dialog>
  );
}
