import { type FileKind, maxSizeOf } from '@css/shared/files';
import { Alert, Button, Dialog, FileUpload, Stack, type UploadState } from '@/ui';
import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';
import { useFileUpload } from '../lib/use-file-upload';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** The most photos one record takes from this dialog. */
const PHOTOS_MAX = 10;
const SENT: ReadonlySet<UploadState> = new Set(['ready', 'quarantined']);
const STOPPED: ReadonlySet<UploadState> = new Set(['failed', 'rejected']);

/**
 * The photos an official adds to a record they made (a field visit, a follow-up): each photo is
 * uploaded to the record under its own kind and slot, and the page reads the record again once a
 * batch has ended, a photo that failed beside it or not.
 */
export function PhotosDialog({
  kind,
  entityType,
  entityId,
  texts,
  accept = PHOTO_TYPES,
  onClose,
  onSent,
}: {
  /** The kind the photos are stored as, also the slot they are listed under. */
  kind: FileKind;
  entityType: string;
  entityId: string;
  texts: { title: string; field: string; hint: string; failed: string };
  /** The types the record takes, when not photos alone. */
  accept?: readonly string[];
  onClose: () => void;
  /** The photos on their way have ended and some are in: the page reads the record again. */
  onSent: () => Promise<unknown>;
}) {
  const tc = useTranslations('common.action');
  const upload = useFileUpload({ kind, entityType, entityId, slot: kind, source: 'gallery' });
  const sent = upload.items.filter((i) => SENT.has(i.state)).length;
  const stopped = upload.items.some((i) => STOPPED.has(i.state));
  const ended = upload.items.every((i) => SENT.has(i.state) || STOPPED.has(i.state));
  // the page hands a new callback on each drawing; the record is read again once per finished
  // batch, never on every drawing, which would cancel each read before it lands
  const latest = useRef(onSent);
  useEffect(() => {
    latest.current = onSent;
  });
  useEffect(() => {
    if (ended && sent > 0) void latest.current();
  }, [ended, sent]);
  return (
    <Dialog
      title={texts.title}
      size="small"
      open
      onClose={onClose}
      fullScreenOnPhone
      actions={
        <Button variant="secondary" onClick={onClose}>
          {tc('close')}
        </Button>
      }
    >
      <Stack gap={2}>
        {stopped && <Alert tone="warning">{texts.failed}</Alert>}
        <FileUpload
          label={texts.field}
          hint={texts.hint}
          value={upload.items}
          onAdd={upload.add}
          onRemove={upload.remove}
          onRetry={upload.retry}
          source={accept.every((type) => type.startsWith('image/')) ? 'camera_or_gallery' : 'file'}
          accept={accept}
          maxSize={Math.max(...accept.map((type) => maxSizeOf(kind, type) ?? 0)) || undefined}
          multiple
          maxFiles={PHOTOS_MAX}
        />
      </Stack>
    </Dialog>
  );
}
