import type { Me } from '@css/shared/auth';
import { Menu, type MenuItemSpec } from '@/ui';
import { PersonTile } from '../PersonPhoto';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { loadStore } from '../../features/applications/use-local-records';
import { promptInstall, showHintAgain, useInstall } from '../../features/sync/install';
import { type LeftOnPhone, LogoutWarning, NOTHING_LEFT } from '../../features/sync/LogoutWarning';
import { logout } from '../../api/client';
import { canExport } from '../../admin/roles';
import { useChooseLanguage } from '../LanguageSwitch';

/**
 * The profile menu of the app bar: my profile, my devices, change password, report a problem and
 * log out; on a phone also the language, which has no room in the bar there. A volunteer's logout
 * with records still on the phone is warned about first, and the count goes to the server.
 */
export function ProfileMenu({ me, withLanguage }: { me: Me; withLanguage: boolean }) {
  const t = useTranslations('nav');
  const ta = useTranslations('auth.account');
  const tl = useTranslations('common.language');
  const ti = useTranslations('sync.install');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { way: installWay } = useInstall();
  const { locale, choose } = useChooseLanguage();
  const other = locale === 'bn' ? 'en' : 'bn';
  const [warning, setWarning] = useState<LeftOnPhone | null>(null);
  /** Ends the session; when the server could not be told, the records lost are noted for the next login to report. */
  const finish = async (count?: number) => {
    // the device is wiped even when the server cannot be told (logout rethrows then)
    await logout(count).catch(async () => {
      if (count)
        await import('../../offline/keys')
          .then((keys) => keys.noteLostPending({ count, reason: 'logout' }))
          .catch(() => undefined);
    });
    await navigate('/login?ended=logout', { replace: true });
  };
  const items: MenuItemSpec[] = [
    { id: 'profile', label: t('profile'), icon: 'user', to: '/account/profile' },
    { id: 'devices', label: ta('devices'), icon: 'devices', to: '/account/sessions' },
    { id: 'password', label: ta('change_password'), icon: 'key', to: '/account/password' },
    // the report names the page it was opened on
    {
      id: 'report_problem',
      label: t('report_problem'),
      icon: 'warning',
      onSelect: () => void navigate('/report-problem', { state: { from: pathname } }),
    },
    // an official's own exports; a volunteer never exports
    ...(canExport(me)
      ? [
          {
            id: 'exports',
            label: t('exports'),
            icon: 'file-download' as const,
            to: '/account/exports',
          },
        ]
      : []),
    ...(withLanguage
      ? [
          {
            id: 'language',
            label: tl(other),
            icon: 'language' as const,
            onSelect: () => choose(other),
          },
        ]
      : []),
    // where the app can be installed from the page: the browser's prompt, or the hint on the home
    ...(installWay !== 'none'
      ? [
          {
            id: 'install',
            label: ti('menu'),
            icon: 'download' as const,
            onSelect: () => {
              showHintAgain();
              if (installWay === 'prompt') void promptInstall();
              else void navigate('/');
            },
          },
        ]
      : []),
    {
      id: 'logout',
      label: ta('logout'),
      icon: 'sign-out',
      onSelect: () => {
        void (async () => {
          const left =
            me.kind === 'volunteer'
              ? await loadStore()
                  .then((store) => store.leftOnPhone())
                  .catch(() => NOTHING_LEFT)
              : NOTHING_LEFT;
          if (left.records + left.photos > 0) setWarning(left);
          else await finish();
        })();
      },
    },
  ];
  return (
    <>
      <Menu label={t('profile_menu')} items={items}>
        <span className="app-profile-chip">
          <PersonTile name={me.displayName} fileId={me.photoFileId} size="sm" />
          <span className="app-user-name" data-testid="profile-name">
            {me.displayName}
          </span>
        </span>
      </Menu>
      {warning !== null && (
        <LogoutWarning
          left={warning}
          onConfirm={(count) => {
            setWarning(null);
            void finish(count > 0 ? count : undefined);
          }}
          onCancel={() => setWarning(null)}
        />
      )}
    </>
  );
}
