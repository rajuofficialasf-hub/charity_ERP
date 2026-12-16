import { Alert, Button, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { PhotoThumbs } from '../../components/PhotoThumbs';
import type { TakenPhoto } from '../../offline/photo-queue';
import { PhotoCamera, type PhotoSource } from './PhotoCamera';

/** The photos a form has taken so far, up to `max`, kept in memory until the form is saved. */
export function useTakenPhotos(max: number) {
  const [photos, setPhotos] = useState<TakenPhoto[]>([]);
  const [unreadable, setUnreadable] = useState(false);
  // photos taken and still being made smaller: a save before they are ready would miss them
  const [preparing, setPreparing] = useState(0);
  return {
    photos,
    full: photos.length >= max,
    unreadable,
    preparing: preparing > 0,
    take: async (prepare: () => Promise<TakenPhoto[]>) => {
      setUnreadable(false);
      setPreparing((n) => n + 1);
      try {
        const taken = await prepare();
        setPhotos((all) => [...all, ...taken].slice(0, max));
      } catch {
        setUnreadable(true);
      } finally {
        setPreparing((n) => n - 1);
      }
    },
    remove: (index: number) => setPhotos((all) => all.filter((_, i) => i !== index)),
  };
}

/** The photos of a form: the camera's button with a hint, and what was taken so far. */
export function TakenPhotos({
  taken,
  source,
  cameraTitle,
  hint,
  error,
}: {
  taken: ReturnType<typeof useTakenPhotos>;
  source: PhotoSource;
  cameraTitle: string;
  hint: string;
  /** What the form still asks of the photos. */
  error?: string | undefined;
}) {
  const t = useTranslations('distribution.today');
  const [camera, setCamera] = useState(false);
  return (
    <Stack gap={1}>
      <Stack direction="row" gap={2} align="center" wrap>
        <Button
          variant="secondary"
          size="small"
          startIcon="camera"
          onClick={() => setCamera(true)}
          disabled={taken.full}
        >
          {t('take_photo')}
        </Button>
        <Text tone="muted" size="small">
          {hint}
        </Text>
      </Stack>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {taken.unreadable ? <Alert tone="error">{t('photo_unreadable')}</Alert> : null}
      {taken.photos.length > 0 ? (
        <PhotoThumbs photos={taken.photos} onRemove={taken.remove} />
      ) : null}
      {camera ? (
        <PhotoCamera
          label={cameraTitle}
          source={source}
          onClose={() => setCamera(false)}
          onTake={(prepare) => {
            setCamera(false);
            void taken.take(prepare);
          }}
        />
      ) : null}
    </Stack>
  );
}
