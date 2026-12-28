import { uuidv7 } from '@css/shared';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { ANIMAL_PHOTO_KINDS, type DonorMessageKind } from '@css/shared/qurbani';
import { Alert, Dialog, Stack, Text } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import type { DonorMessagesResult } from '../../../api/schemas';
import { OpenablePhoto } from '../../../features/photos/OpenablePhoto';
import { DialogActions } from '../../DialogActions';
import { type Animal, sendDonorMessages } from './qurbani-api';

/**
 * Whether the donors of an animal may be told now: the pre-notification once the animal is given
 * and its donors not yet told, the photo email once they were told and its three photos are in.
 */
export function readyFor(kind: DonorMessageKind, animal: Animal): boolean {
  return kind === 'pre_notification'
    ? animal.state === 'animal_allocated'
    : animal.state === 'notified' && animal.photos.length === ANIMAL_PHOTO_KINDS.length;
}

/**
 * The office's press that tells the donors of the ticked animals: the pre-notification, or the
 * email with the three photos, which shows each animal's photos so the ones sent are the ones
 * seen. Names how many animals and donors it reaches, the animals left out and why, and the cows
 * with free shares; what came of it (the messages queued, the donors with no address) goes back
 * to the page.
 */
export function SendMessagesDialog({
  projectId,
  kind,
  animals,
  onClose,
  onDone,
  onFailed,
}: {
  projectId: string;
  kind: DonorMessageKind;
  animals: readonly Animal[];
  onClose: () => void;
  onDone: (result: DonorMessagesResult) => void;
  /** A refused press: the page reads the animals again, so a second try sends what is there now. */
  onFailed: () => void;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const ts = useTranslations('admin.projects.qurbani.send_dialog');
  const tc = useTranslations('common.action');
  const tstate = useTranslations('common.state');
  const locale = useLocale() as Locale;
  const count = (n: number) => formatCount(n, locale);
  const name = (a: Animal) => t(`animal.${a.type}`, { number: a.number });
  // one key while the dialog is open: a lost answer retried sends the messages once
  const [key] = useState(() => uuidv7());
  const ready = animals.filter((a) => readyFor(kind, a));
  const left = animals.filter((a) => !readyFor(kind, a));
  const donors = new Set(ready.flatMap((a) => a.shares.map((s) => s.donorId))).size;
  const notFull = ready.filter((a) => a.type === 'cow' && !a.full);
  const send = useMutation({
    mutationFn: () =>
      sendDonorMessages(projectId, key, {
        kind,
        animalIds: ready.map((a) => a.id),
        ...(kind === 'animal_photos'
          ? { fileIds: ready.flatMap((a) => a.photos.map((p) => p.fileId)) }
          : {}),
      }),
    onSuccess: onDone,
    onError: () => onFailed(),
  });
  const failure = send.error
    ? send.error instanceof ApiFailure
      ? send.error.message
      : tstate('error.text')
    : null;

  return (
    <Dialog
      title={ts(`title.${kind}`)}
      size={kind === 'animal_photos' ? 'large' : 'medium'}
      open
      onClose={onClose}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={ts('confirm', { count: count(ready.length) })}
          onSubmit={() => send.mutate()}
          pending={send.isPending}
          disabled={ready.length === 0}
        />
      }
    >
      <Stack gap={2}>
        {failure ? <Alert tone="error">{failure}</Alert> : null}
        <Text>{ts('reach', { animals: count(ready.length), donors: count(donors) })}</Text>
        {kind === 'pre_notification' ? (
          <Text tone="muted">{ts('what.pre_notification')}</Text>
        ) : null}
        {notFull.length ? (
          <Alert tone="warning">
            {ts('not_full', {
              names: notFull
                .map((a) => ts('free_of', { name: name(a), count: count(a.free) }))
                .join(', '),
            })}
          </Alert>
        ) : null}
        {left.length ? (
          <Alert tone="info">
            {ts(`left.${kind}`, {
              count: count(left.length),
              names: left.map(name).join(', '),
            })}
          </Alert>
        ) : null}
        {kind === 'animal_photos'
          ? ready.map((a) => {
              const refs = a.photos.map((p) => ({
                fileId: p.fileId,
                alt: ts('photo_alt', { name: name(a), kind: ts(`photo.${p.kind}`) }),
              }));
              return (
                <section key={a.id} className="animal-photo-row" aria-label={name(a)}>
                  <strong>{name(a)}</strong>
                  <div className="animal-photo-thumbs">
                    {refs.map((ref, index) => (
                      <OpenablePhoto key={ref.fileId} photos={refs} index={index} />
                    ))}
                  </div>
                </section>
              );
            })
          : null}
      </Stack>
    </Dialog>
  );
}
