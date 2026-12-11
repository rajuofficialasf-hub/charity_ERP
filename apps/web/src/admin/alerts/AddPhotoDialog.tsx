import { Alert, Button, Dialog, FileUpload, Stack } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslations } from 'use-intl';
import { ROW_PHOTOS_MAX } from '@css/shared/distribution';
import { PHOTO_LIMIT, PHOTO_TYPES, useRowPhotos } from '../projects/distribution/row-photos';
import { ALERTS_KEY } from './alerts-api';

/**
 * Adds the photo of damaged goods from their alert: the photos go to the row, as from the office's
 * record or the volunteer's phone, and the alerts are read again once every one of them is in.
 */
export function AddPhotoDialog({
  activityId,
  onClose,
}: {
  activityId: string;
  onClose: () => void;
}) {
  const t = useTranslations('admin.alerts.photos');
  const tc = useTranslations('common.action');
  const queryClient = useQueryClient();
  const photos = useRowPhotos(activityId);
  useEffect(() => {
    if (!photos.sent) return;
    void queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
    onClose();
  }, [photos.sent, queryClient, onClose]);
  return (
    <Dialog
      title={t('dialog_title')}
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
        {photos.stopped && <Alert tone="warning">{t('failed')}</Alert>}
        <FileUpload
          label={t('field')}
          hint={t('hint')}
          required
          source="camera_or_gallery"
          accept={PHOTO_TYPES}
          maxSize={PHOTO_LIMIT}
          multiple
          maxFiles={ROW_PHOTOS_MAX}
          value={photos.items}
          onAdd={photos.add}
          onRemove={photos.remove}
          onRetry={photos.retry}
        />
      </Stack>
    </Dialog>
  );
}
