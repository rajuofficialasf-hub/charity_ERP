import { ROW_PHOTOS_MAX } from '@css/shared/distribution';
import { maxSizeOf } from '@css/shared/files';
import { FileUpload, type FileUploadProps, type UploadState } from '@/ui';
import { useFileUpload } from '../../../lib/use-file-upload';

// the slot of a row's own photos, as the phone sends them; the offline store stays out of the
// office's pages
const ROW_PHOTO_SLOT = 'distribution_proof';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const PHOTO_LIMIT = maxSizeOf('distribution_proof', 'image/jpeg') ?? undefined;
/** A photo in these states is on the server. */
const SENT: ReadonlySet<UploadState> = new Set(['ready', 'quarantined']);
/** A photo in these states did not go, and waits for the official. */
const STOPPED: ReadonlySet<UploadState> = new Set(['failed', 'rejected']);

/**
 * The photos of damaged goods a written row sends to the row's activity from the office's
 * computer, as the volunteer's phone sends its own. The same field picks the photos before the row
 * is written and shows them going up after it.
 */
export function useRowPhotos(activityId: string | null) {
  const upload = useFileUpload({
    kind: 'distribution_proof',
    entityType: 'activity',
    entityId: activityId ?? '',
    slot: ROW_PHOTO_SLOT,
    source: 'gallery',
  });
  const sent = upload.items.length > 0 && upload.items.every((i) => SENT.has(i.state));
  const stopped = upload.items.some((i) => STOPPED.has(i.state));
  return { ...upload, sent, stopped };
}

/** The field of a row's damage photos: photos only, at least one, at most the row's limit. */
export function RowPhotosField(
  props: Pick<
    FileUploadProps,
    'label' | 'hint' | 'error' | 'value' | 'onAdd' | 'onRemove' | 'onRetry'
  >,
) {
  return (
    <FileUpload
      {...props}
      required
      source="camera_or_gallery"
      accept={PHOTO_TYPES}
      maxSize={PHOTO_LIMIT}
      multiple
      maxFiles={ROW_PHOTOS_MAX}
    />
  );
}
