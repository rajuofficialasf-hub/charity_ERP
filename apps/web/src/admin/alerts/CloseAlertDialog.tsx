import { Alert as Notice, ConfirmDialog } from '@/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { ATTENTION_KEY } from '../../features/home/home-api';
import { useAlertTexts } from './AlertRow';
import { type Alert, ALERTS_KEY, closeAlert } from './alerts-api';

/** The answers that mean the alert is no longer as it was read: changed, or already closed. */
const STALE = [409, 412];

/**
 * Asks why an alert about something that happened is closed, and closes it as it was read. The
 * comment is kept with the close. An alert that changed in the meantime is not closed: the lists
 * are read again and the reader is told.
 */
export function CloseAlertDialog({
  alert,
  onDone,
  onCancel,
}: {
  alert: Alert;
  /** The alert is closed (`true`), or it had changed and the lists were read again. */
  onDone: (closed: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('admin.alerts.close_dialog');
  const texts = useAlertTexts();
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ALERTS_KEY }),
      queryClient.invalidateQueries({ queryKey: ATTENTION_KEY }),
    ]);
  const close = useMutation({
    mutationFn: (comment: string) => closeAlert(alert.id, alert.version, comment.trim()),
    onSuccess: async () => {
      await refresh();
      onDone(true);
    },
    onError: async (error) => {
      if (!(error instanceof ApiFailure) || !STALE.includes(error.status)) return;
      await refresh();
      onDone(false);
    },
  });
  // the server's refusal in its own words; anything else is a request that got no answer
  const failure = !close.isError
    ? null
    : close.error instanceof ApiFailure
      ? (close.error.details[0]?.message ?? close.error.message)
      : t('offline');
  return (
    <ConfirmDialog
      open
      title={t('title')}
      message={
        <>
          <p>
            {texts.kind(alert)}: {texts.sentence(alert)}
          </p>
          <p>{t('message')}</p>
          {failure && <p className="admin-error">{failure}</p>}
        </>
      }
      reasonRequired
      reasonLabel={t('comment')}
      confirmLabel={t('confirm')}
      pending={close.isPending}
      onConfirm={(comment) => close.mutate(comment)}
      onCancel={onCancel}
    />
  );
}

/**
 * The close of an alert for a list of alerts: `ask` opens the dialog for one of them, `dialog` is
 * the dialog while it is open, and `notice` says what came of the last close.
 */
export function useAlertClose(): {
  ask: (alert: Alert) => void;
  dialog: ReactNode;
  notice: ReactNode;
} {
  const t = useTranslations('admin.alerts.close_dialog');
  const [target, setTarget] = useState<Alert | null>(null);
  const [outcome, setOutcome] = useState<'closed' | 'changed' | null>(null);
  return {
    ask: (alert) => {
      setOutcome(null);
      setTarget(alert);
    },
    dialog: target ? (
      <CloseAlertDialog
        alert={target}
        onDone={(closed) => {
          setTarget(null);
          setOutcome(closed ? 'closed' : 'changed');
        }}
        onCancel={() => setTarget(null)}
      />
    ) : null,
    notice: outcome ? (
      <Notice
        tone={outcome === 'closed' ? 'success' : 'warning'}
        onDismiss={() => setOutcome(null)}
      >
        {t(outcome === 'closed' ? 'done' : 'changed')}
      </Notice>
    ) : null,
  };
}
