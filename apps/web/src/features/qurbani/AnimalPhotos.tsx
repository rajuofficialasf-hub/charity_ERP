import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, type ColorTone, Skeleton, Text } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import type { AnimalOnPhone } from '../../api/schemas/sync';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { useOnline } from '../../components/shell/use-online';
import type { AnimalSlot, AnimalSlotKind } from '../../offline/animals-store';
import type { TakenPhoto } from '../../offline/photo-queue';
import { PhotoCamera } from '../photos/PhotoCamera';
import { failureReason } from '../sync/failure-reason';
import { spotName } from './animal-name';
import { animalSlotsKey, loadAnimalsStore, useAnimalSet, useAnimalSlots } from './qurbani-api';
import './qurbani.css';

const SLOT_TONE: Record<AnimalSlot['state'], ColorTone> = {
  missing: 'warning',
  waiting: 'info',
  sent: 'success',
  refused: 'error',
};

/** The message key of a photo the queue refused for want of space. */
const BUDGET_FULL = 'offline.photo_budget_full';

/**
 * The three photos of one animal on its volunteer's phone: the animal, the meat and the packet,
 * each taken with the in-app camera and kept in the phone's photo queue, so they are taken at the
 * Qurbani without network and go up when it returns. Once the photos went to the donors, none is
 * taken again.
 */
export function AnimalPhotosPage() {
  const t = useTranslations('projects.animals');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <AnimalView />
        </>
      )}
    </AccountPage>
  );
}

function AnimalView() {
  const { projectId = '', animalId = '' } = useParams();
  const t = useTranslations('projects.animals');
  const locale = useLocale() as Locale;
  const online = useOnline();
  const set = useAnimalSet(projectId);
  const animal = set.data?.animals.find((a) => a.animalId === animalId);
  const slots = useAnimalSlots(projectId, set.isPending ? undefined : animal ? [animal] : []);
  const back = <Link to={`/my-projects/${projectId}/animals`}>{t('back')}</Link>;
  if (set.isPending || slots.isPending) return <Skeleton shape="card" />;
  if (!animal)
    return (
      <div className="animals-page">
        {back}
        <Alert tone="info">{t('not_found')}</Alert>
      </div>
    );
  const mine = slots.data?.get(animal.animalId) ?? [];
  const sent = mine.filter((s) => s.state === 'sent').length;
  const name = t(`name.${animal.type}`, { number: animal.number });
  const place = spotName(animal.spot, locale);
  return (
    <div className="animals-page">
      {back}
      <h2 className="animals-name">{name}</h2>
      {place ? <Text tone="muted">{t('spot', { place })}</Text> : null}
      {sent ? <Text>{t('sent_count', { count: formatCount(sent, locale) })}</Text> : null}
      {animal.photosSent ? (
        <Alert tone="success">{t('photos_gone')}</Alert>
      ) : !online ? (
        <Alert tone="info">{t('offline_note')}</Alert>
      ) : null}
      {mine.map((slot) => (
        <SlotCard key={slot.kind} projectId={projectId} animal={animal} name={name} slot={slot} />
      ))}
    </div>
  );
}

function SlotCard({
  projectId,
  animal,
  name,
  slot,
}: {
  projectId: string;
  animal: AnimalOnPhone;
  name: string;
  slot: AnimalSlot;
}) {
  const t = useTranslations('projects.animals');
  const te = useTranslations('errors');
  const queryClient = useQueryClient();
  const [camera, setCamera] = useState(false);
  const [problem, setProblem] = useState<'unreadable' | 'full' | null>(null);
  const [saving, setSaving] = useState(false);
  const label = t(`slot.${slot.kind}`);
  const take = async (prepare: () => Promise<TakenPhoto[]>) => {
    setProblem(null);
    setSaving(true);
    try {
      const [photo] = await prepare();
      if (!photo) return;
      const store = await loadAnimalsStore();
      await store.queueAnimalPhoto({
        animalId: animal.animalId,
        slot: slot.kind as AnimalSlotKind,
        photo,
      });
      await queryClient.invalidateQueries({ queryKey: animalSlotsKey(projectId) });
    } catch (error) {
      setProblem(error instanceof Error && error.message === BUDGET_FULL ? 'full' : 'unreadable');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card
      title={label}
      headingLevel={3}
      action={<Chip tone={SLOT_TONE[slot.state]}>{t(`state.${slot.state}`)}</Chip>}
    >
      <div className="animals-stack">
        {slot.state === 'refused' ? (
          <Alert tone="error">{failureReason(te, slot.failureCode, null, t('refused'))}</Alert>
        ) : null}
        {problem ? (
          <Alert tone="error">{problem === 'full' ? t('photo_full') : t('photo_unreadable')}</Alert>
        ) : null}
        {animal.photosSent ? null : (
          <Button
            variant={slot.state === 'missing' || slot.state === 'refused' ? 'primary' : 'secondary'}
            startIcon="camera"
            loading={saving}
            onClick={() => setCamera(true)}
          >
            {slot.state === 'missing' ? t('take') : t('retake')}
          </Button>
        )}
      </div>
      {camera ? (
        <PhotoCamera
          label={t('camera', { name, slot: label })}
          source="camera_only"
          onClose={() => setCamera(false)}
          onTake={(prepare) => {
            setCamera(false);
            void take(prepare);
          }}
        />
      ) : null}
    </Card>
  );
}
