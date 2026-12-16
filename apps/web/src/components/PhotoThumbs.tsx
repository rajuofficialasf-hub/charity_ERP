import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { IconButton } from '@/ui';
import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import './photo-thumbs.css';

/**
 * One photo as a small preview: its address is made and let go inside one effect, so a second run
 * of the effect makes it again.
 */
function PhotoThumb({ blob, alt }: { blob: Blob; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={image} alt={alt} />;
}

/** Photos just taken as small previews, each with its own button to let it go. */
export function PhotoThumbs({
  photos,
  onRemove,
}: {
  photos: readonly { blob: Blob }[];
  onRemove: (index: number) => void;
}) {
  const t = useTranslations('distribution.today');
  const locale = useLocale() as Locale;
  return (
    <ul className="photo-thumbs">
      {photos.map((photo, index) => {
        const n = formatCount(index + 1, locale);
        return (
          // the photos have no id of their own on the phone yet; their place names them
          <li key={index}>
            <PhotoThumb blob={photo.blob} alt={t('photo_alt', { n })} />
            <IconButton
              label={t('remove_photo', { n })}
              icon="close"
              size="small"
              onClick={() => onRemove(index)}
            />
          </li>
        );
      })}
    </ul>
  );
}
