import { maxSizeOf } from '@css/shared/files';
import { formatCount, formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { type AnimalPhotoKind, ANIMAL_PHOTO_KINDS } from '@css/shared/qurbani';
import { Alert, Button, Chip, FileUpload, Stack, Text, type UploadState } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../../components/LoadError';
import { OpenablePhoto } from '../../../features/photos/OpenablePhoto';
import { useFileUpload } from '../../../lib/use-file-upload';
import { type Animal, animalPhotos, animalsKey } from './qurbani-api';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const SENT: ReadonlySet<UploadState> = new Set(['ready', 'quarantined']);

/**
 * An animal's three photos (animal, meat, packet) as the office checks them before the photo
 * email: each with where it came from, when it was taken, who added it and whether the scan
 * cleared it, a kind still missing named as such. An official of the region replaces one from a
 * file until the email is pressed; the volunteer takes them with the camera on the phone.
 */
export function PhotosReview({
  animal,
  mayReplace,
  onChanged,
}: {
  animal: Animal;
  mayReplace: boolean;
  /** A photo was replaced: the page reads the animals again. */
  onChanged: () => void;
}) {
  const tp = useTranslations('admin.projects.qurbani.photos');
  const t = useTranslations('admin.projects.qurbani');
  const locale = useLocale() as Locale;
  const key = [...animalsKey(animal.projectId), 'photos', animal.id] as const;
  const photos = useQuery({ queryKey: key, queryFn: () => animalPhotos(animal.id) });
  const [replacing, setReplacing] = useState<AnimalPhotoKind | null>(null);
  if (photos.isPending) return <Text tone="muted">{tp('loading')}</Text>;
  if (photos.error) return <LoadError error={photos.error} onRetry={() => void photos.refetch()} />;
  const view = photos.data;
  const name = t(`animal.${animal.type}`, { number: animal.number });
  const refs = view.photos.map((p) => ({
    fileId: p.fileId,
    alt: tp('alt', { name, kind: tp(`kind.${p.kind}`) }),
  }));
  const open = mayReplace && !view.sent;

  return (
    <Stack gap={2}>
      {view.sent ? <Alert tone="success">{tp('sent')}</Alert> : null}
      {view.missing.length && !view.sent ? (
        <Alert tone="info">
          {tp('missing', {
            count: formatCount(view.missing.length, locale),
            kinds: view.missing.map((k) => tp(`kind.${k}`)).join(', '),
          })}
        </Alert>
      ) : null}
      <ul className="animal-photo-slots">
        {ANIMAL_PHOTO_KINDS.map((kind) => {
          const photo = view.photos.find((p) => p.kind === kind);
          const index = photo ? view.photos.indexOf(photo) : -1;
          return (
            <li key={kind} className="animal-photo-slot">
              <strong>{tp(`kind.${kind}`)}</strong>
              {photo ? (
                <>
                  <OpenablePhoto photos={refs} index={index} />
                  <Text size="small" tone="muted">
                    {[
                      tp(`source.${photo.source}`),
                      photo.capturedAt
                        ? tp('captured', { at: formatDateTime(photo.capturedAt, locale) })
                        : null,
                      photo.uploadedByName,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {photo.virusScan === 'clean' || photo.virusScan === 'skipped' ? null : (
                    <Chip tone={photo.virusScan === 'infected' ? 'error' : 'warning'}>
                      {tp(photo.virusScan === 'infected' ? 'scan_blocked' : 'scan_waiting')}
                    </Chip>
                  )}
                </>
              ) : (
                <Text tone="muted">{tp('none')}</Text>
              )}
              {open && replacing !== kind ? (
                <Button variant="secondary" size="small" onClick={() => setReplacing(kind)}>
                  {photo ? tp('replace') : tp('add')}
                </Button>
              ) : null}
              {open && replacing === kind ? (
                <ReplacePhoto
                  animalId={animal.id}
                  kind={kind}
                  label={tp('replace_field', { kind: tp(`kind.${kind}`) })}
                  onDone={() => {
                    setReplacing(null);
                    void photos.refetch();
                    onChanged();
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}

/** One photo of an animal's slot replaced from a file, the page told once it is in. */
function ReplacePhoto({
  animalId,
  kind,
  label,
  onDone,
}: {
  animalId: string;
  kind: AnimalPhotoKind;
  label: string;
  onDone: () => void;
}) {
  const tp = useTranslations('admin.projects.qurbani.photos');
  const upload = useFileUpload({
    kind: 'animal_photo',
    entityType: 'animal',
    entityId: animalId,
    slot: kind,
    source: 'gallery',
  });
  const done = upload.items.some((i) => SENT.has(i.state));
  // the page hands a new callback on each drawing: it is told once, when the photo is in
  const latest = useRef(onDone);
  useEffect(() => {
    latest.current = onDone;
  });
  useEffect(() => {
    if (done) latest.current();
  }, [done]);
  return (
    <FileUpload
      label={label}
      hint={tp('replace_hint')}
      value={upload.items}
      onAdd={upload.add}
      onRemove={upload.remove}
      onRetry={upload.retry}
      source="gallery"
      accept={PHOTO_TYPES}
      maxSize={Math.max(...PHOTO_TYPES.map((type) => maxSizeOf('animal_photo', type) ?? 0))}
    />
  );
}
