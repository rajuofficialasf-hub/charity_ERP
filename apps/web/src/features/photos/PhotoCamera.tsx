import { CameraCapture, type CapturedPhoto } from '@/ui';
import type { TakenPhoto } from '../../offline/photo-queue';
import { fromCamera, fromGallery } from '../distribution/row-photo';

/** Where a project lets a photo come from. */
export type PhotoSource = 'camera_only' | 'camera_or_gallery';

/** The in-app camera, with the gallery beside it where the project allows one. */
export function PhotoCamera({
  label,
  source,
  onClose,
  onTake,
}: {
  label: string;
  source: PhotoSource;
  onClose: () => void;
  /** Hands over the work of making the photos ready, which may fail on an unreadable file. */
  onTake: (prepare: () => Promise<TakenPhoto[]>) => void;
}) {
  const gallery = source === 'camera_or_gallery';
  return (
    <CameraCapture
      open
      label={label}
      source={gallery ? 'camera_or_gallery' : 'camera'}
      onClose={onClose}
      onCapture={(photo: CapturedPhoto) => onTake(async () => [await fromCamera(photo)])}
      {...(gallery
        ? { onGallery: (files: File[]) => onTake(() => Promise.all(files.map(fromGallery))) }
        : {})}
    />
  );
}
