import { OpenablePhoto } from './OpenablePhoto';
import type { PhotoRef } from './PhotoViewerDialog';
import './photos.css';

/** The photos of one record side by side, each opening large among the others, with its download. */
export function PhotoRow({ photos, title }: { photos: readonly PhotoRef[]; title?: string }) {
  return (
    <div className="photo-row">
      {photos.map((photo, i) => (
        <OpenablePhoto key={photo.fileId} photos={photos} index={i} {...(title ? { title } : {})} />
      ))}
    </div>
  );
}
