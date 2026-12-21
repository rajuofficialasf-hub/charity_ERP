import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Card, Chip, ContactList, type ContactItem, Stack } from '@/ui';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { type ProfileFigure, type ProfileMark, ProfileNow } from '../../components/ProfileGlance';
import { mailLink, telLink } from '../contact-links';
import type { VolunteerProfile } from './volunteers-api';

/** The parts a volunteer's profile opens in. */
export type VolunteerTab = 'summary' | 'info' | 'documents' | 'work' | 'history' | 'devices';

const SHOWN = 3;

type Contacts = Pick<VolunteerProfile, 'mobile' | 'email' | 'whatsapp' | 'facebookId'>;

/** The ways to reach a volunteer, each with the link that opens it. */
export function useVolunteerContacts(p: Contacts): ContactItem[] {
  const t = useTranslations('admin.volunteers.profile');
  const tf = useTranslations('registration');
  const facebookUrl = p.facebookId && /^https?:\/\//i.test(p.facebookId) ? p.facebookId : null;
  const whatsappDigits = p.whatsapp?.replace(/\D/g, '');
  return [
    ...(p.mobile
      ? [
          {
            id: 'mobile',
            icon: 'phone' as const,
            label: tf('form.mobile'),
            value: p.mobile,
            href: telLink(p.mobile),
            actionLabel: t('call'),
            copy: true,
          },
        ]
      : []),
    ...(p.email
      ? [
          {
            id: 'email',
            icon: 'mail' as const,
            label: tf('form.email'),
            value: p.email,
            href: mailLink(p.email),
            actionLabel: t('send_email'),
            copy: true,
          },
        ]
      : []),
    ...(p.whatsapp && whatsappDigits
      ? [
          {
            id: 'whatsapp',
            icon: 'message' as const,
            label: tf('form.whatsapp'),
            value: p.whatsapp,
            // a Bangladeshi number without its country code gets one
            href: `https://wa.me/${whatsappDigits.startsWith('0') ? `88${whatsappDigits}` : whatsappDigits}`,
            actionLabel: t('open_whatsapp'),
            external: true,
          },
        ]
      : []),
    ...(p.facebookId
      ? [
          {
            id: 'facebook',
            icon: 'globe' as const,
            label: tf('form.facebook'),
            value: p.facebookId,
            ...(facebookUrl
              ? { href: facebookUrl, actionLabel: t('open_facebook'), external: true }
              : {}),
          },
        ]
      : []),
  ];
}

/** The figures under a volunteer's head: the projects, the team and, where sent, the category. */
export function useVolunteerFigures(p: VolunteerProfile): ProfileFigure[] {
  const t = useTranslations('admin.volunteers.profile');
  const locale = useLocale() as Locale;
  return [
    { id: 'projects', label: t('figures.projects'), value: formatCount(p.projects.length, locale) },
    { id: 'team', label: t('figures.team'), value: formatCount(p.team.length, locale) },
    { id: 'category', label: t('figures.category'), value: p.category },
  ];
}

/**
 * The first part of a volunteer's profile: what a reader should know now (a block, a rejection, a
 * closed account, the inactive mark), the ways to reach the person, the projects of the newest
 * year and the team. Every mark leads to the part that holds the whole of it.
 */
export function VolunteerSummary({
  profile: p,
  identity,
  onOpen,
}: {
  profile: VolunteerProfile;
  /** Whether the NID stands here with its copy; on a wide screen the head carries it. */
  identity: boolean;
  onOpen: (tab: VolunteerTab) => void;
}) {
  const t = useTranslations('admin.volunteers.profile');
  const tf = useTranslations('registration');
  const tg = useTranslations('common.glance');
  const locale = useLocale() as Locale;
  const lead = (tab: VolunteerTab) => ({ label: tg('see'), onClick: () => onOpen(tab) });
  const reason = (text: string | null | undefined) =>
    text ? t('now.reason_line', { reason: text }) : undefined;

  const marks: ProfileMark[] = [
    ...(p.blocklist.blocked
      ? [
          {
            id: 'blocklisted',
            tone: 'error' as const,
            icon: 'block' as const,
            text: p.blocklist.blockedAt
              ? t('blocked_since', { date: formatDate(p.blocklist.blockedAt) })
              : t('now.blocklisted'),
            detail: reason(p.blocklist.reason),
            action: lead('history'),
          },
        ]
      : []),
    ...(p.rejected
      ? [
          {
            id: 'rejected',
            tone: 'error' as const,
            icon: 'file' as const,
            text: t('now.rejected'),
            detail: reason(p.rejected.reason),
            action: lead('history'),
          },
        ]
      : []),
    // a rejection closes the account too, and is told once
    ...(p.state === 'blocked' || (p.state === 'deactivated' && !p.rejected)
      ? [
          {
            id: 'account',
            tone: (p.state === 'blocked' ? 'error' : 'warning') as 'error' | 'warning',
            icon: 'user' as const,
            text: t(`now.${p.state}`),
          },
        ]
      : []),
    ...(p.state === 'pending'
      ? [
          {
            id: 'pending',
            tone: 'info' as const,
            icon: 'calendar' as const,
            text: t('now.pending'),
            action: lead('history'),
          },
        ]
      : []),
    ...(p.inactiveFlag
      ? [
          {
            id: 'inactive',
            tone: 'warning' as const,
            icon: 'history' as const,
            text: t('now.inactive'),
            action: lead('work'),
          },
        ]
      : []),
  ];

  const contacts = useVolunteerContacts(p);
  const details: ContactItem[] = [
    ...(identity && p.nid
      ? [{ id: 'nid', icon: 'hash' as const, label: tf('form.nid'), value: p.nid, copy: true }]
      : []),
    ...contacts,
  ];

  const year = Math.max(...p.projects.map((project) => project.year));
  const newest = p.projects.filter((project) => project.year === year);

  return (
    <div className="admin-profile-summary">
      <ProfileNow title={tg('now')} none={tg('nothing')} marks={marks} />
      {details.length > 0 && (
        <Card title={t('contact')}>
          <ContactList items={details} />
        </Card>
      )}
      <Card
        title={
          newest.length > 0
            ? t('summary.projects_title', { year: String(year) })
            : t('sections.projects')
        }
        action={
          p.projects.length > Math.min(newest.length, SHOWN) ? (
            <Button variant="text" size="small" onClick={() => onOpen('work')}>
              {tg('all')}
            </Button>
          ) : undefined
        }
      >
        {newest.length === 0 ? (
          <p className="admin-muted">{t('no_projects')}</p>
        ) : (
          <ul className="admin-plain-list">
            {newest.slice(0, SHOWN).map((project) => (
              <li key={project.id}>
                <Stack direction="row" wrap align="center" gap={2}>
                  <strong>{locale === 'en' ? project.nameEn : project.nameBn}</strong>
                  {project.isPaid && <Chip tone="info">{t('paid')}</Chip>}
                </Stack>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {p.team.length > 0 && (
        <Card
          title={t('sections.team')}
          action={
            p.team.length > SHOWN ? (
              <Button variant="text" size="small" onClick={() => onOpen('work')}>
                {tg('all')}
              </Button>
            ) : undefined
          }
        >
          <ul className="admin-plain-list">
            {p.team.slice(0, SHOWN).map((member) => (
              <li key={member.id}>
                <Link to={`/admin/volunteers/${member.id}`}>{member.displayName}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
