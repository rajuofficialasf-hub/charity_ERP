import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, ConfirmDialog } from '@/ui';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useOffline } from '../../offline/OfflineProvider';
import { loadStore } from '../applications/use-local-records';

/** What a logout would lose from this phone. */
export interface LeftOnPhone {
  records: number;
  photos: number;
}
export const NOTHING_LEFT: LeftOnPhone = { records: 0, photos: 0 };

/**
 * The warning before a logout that would lose records or photos still on this phone
 * (docs/architecture/OFFLINE_SYNC.md, local storage security): the count, a sync from the
 * dialog, and a second confirmation before anything is wiped. Confirming with nothing left to
 * send logs out at once.
 */
export function LogoutWarning({
  left: initial,
  onConfirm,
  onCancel,
}: {
  left: LeftOnPhone;
  /** The person insists; the count is the records that still wait at that moment. */
  onConfirm: (records: number) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('sync.logout');
  const locale = useLocale() as Locale;
  const { syncNow } = useOffline();
  const [left, setLeft] = useState(initial);
  const [step, setStep] = useState<1 | 2>(1);
  const [syncing, setSyncing] = useState(false);

  const syncFirst = async () => {
    setSyncing(true);
    try {
      await syncNow();
      const now = await loadStore()
        .then((s) => s.leftOnPhone())
        .catch(() => left);
      setLeft(now);
      if (now.records + now.photos === 0) onConfirm(0);
    } finally {
      setSyncing(false);
    }
  };
  // the words name what is left: the records, the photos, or both
  const which = left.photos === 0 ? 'records' : left.records === 0 ? 'photos' : 'both';
  const values = {
    n: which === 'photos' ? left.photos : left.records,
    count: formatCount(which === 'photos' ? left.photos : left.records, locale),
    r: left.records,
    records: formatCount(left.records, locale),
    p: left.photos,
    photos: formatCount(left.photos, locale),
  };
  const body = { records: 'body', photos: 'body_photos', both: 'body_both' } as const;
  const final = {
    records: 'body_final',
    photos: 'body_final_photos',
    both: 'body_final_both',
  } as const;

  return (
    <>
      <ConfirmDialog
        open={step === 1}
        title={t('title')}
        message={
          <>
            <p>{t(body[which], values)}</p>
            <Button
              variant="secondary"
              size="small"
              loading={syncing}
              onClick={() => void syncFirst()}
            >
              {t('sync_first')}
            </Button>
          </>
        }
        tone="danger"
        confirmLabel={t('continue')}
        pending={syncing}
        onConfirm={() => setStep(2)}
        onCancel={onCancel}
      />
      <ConfirmDialog
        open={step === 2}
        title={t('title_final')}
        message={t(final[which], values)}
        tone="danger"
        confirmLabel={t('confirm_final')}
        onConfirm={() => onConfirm(left.records)}
        onCancel={onCancel}
      />
    </>
  );
}
