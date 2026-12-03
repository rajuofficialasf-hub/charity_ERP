import type { CapturedPhoto } from '@/ui';
import type { RowPhoto } from '../../offline/distribution-store';
import { compressImage } from '../../lib/compress';
import { readPhotoMeta } from '../../lib/photo-meta';

/** The smaller JPEG of a photo, named as the camera or the gallery named it. */
async function smaller(file: File): Promise<{ blob: Blob; name: string; mime: string }> {
  const blob = await compressImage(file);
  return { blob, name: file.name, mime: blob.type || file.type };
}

/** A photo the in-app camera took, with the moment of the shutter and the fresh position. */
export async function fromCamera(photo: CapturedPhoto): Promise<RowPhoto> {
  const { blob, name, mime } = await smaller(photo.file);
  return {
    blob,
    facts: {
      name,
      mime,
      source: 'camera',
      capturedAt: photo.capturedAt,
      ...(photo.gps ? { gps: { lat: photo.gps.lat, lng: photo.gps.lng } } : {}),
    },
  };
}

/** A photo chosen from the gallery, with the time and place its own metadata gives, if any. */
export async function fromGallery(file: File): Promise<RowPhoto> {
  // the metadata is read before the compression drops it
  const meta = await readPhotoMeta(file);
  const { blob, name, mime } = await smaller(file);
  return {
    blob,
    facts: {
      name,
      mime,
      source: 'gallery',
      ...(meta.capturedAt ? { capturedAt: meta.capturedAt } : {}),
      ...(meta.gps ? { gps: meta.gps } : {}),
    },
  };
}
