import { formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { ATTENTION_KEY, attention } from './home-api';

/**
 * The red notice on the home of the Admins, the Department Head and the Monitoring Team while the
 * fixed one-time code is in use, with the end time of the pilot's code. The server tells only
 * them; the code itself never reaches a screen.
 */
export function DummyOtpBanner() {
  const t = useTranslations('admin.settings.channels');
  const th = useTranslations('home.dummy_otp');
  const locale = useLocale() as Locale;
  const notice = useQuery({
    queryKey: ATTENTION_KEY,
    queryFn: attention,
    select: (page) => page.meta?.dummyOtp ?? null,
  });
  if (!notice.data) return null;
  return (
    <Alert tone="error" title={t('dummy_title')}>
      {notice.data.until
        ? th('until', { date: formatDateTime(notice.data.until, locale) })
        : t('dummy_text')}
    </Alert>
  );
}
