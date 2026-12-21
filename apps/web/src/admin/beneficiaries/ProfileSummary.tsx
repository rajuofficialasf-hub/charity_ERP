import { formatBenNo } from '@css/shared/beneficiaries';
import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Button, Card, Chip, ContactList, type ContactItem, Stack } from '@/ui';
import { useLocale, useTranslations } from 'use-intl';
import { type ProfileMark, ProfileNow } from '../../components/ProfileGlance';
import { stateLabel, stateTone } from '../../features/applications/status';
import { telLink } from '../contact-links';
import type { BeneficiaryProfile } from './beneficiaries-api';

/** The parts a beneficiary's profile opens in; a part with nothing for the reader is not offered. */
export type ProfileTab = 'summary' | 'info' | 'help' | 'files' | 'history';

const RECENT = 3;

/**
 * The first part of a beneficiary's profile: what a reader should know now, the numbers and the
 * contact with a copy and a call (where the head does not carry them), and the newest applications
 * with their states. Every mark leads to the part that holds the whole of it.
 */
export function ProfileSummary({
  profile: p,
  identity,
  area,
  keyDetails,
  projectName,
  offered,
  onOpen,
}: {
  profile: BeneficiaryProfile;
  /** The NID or the birth registration number, for a reader who sees identity numbers. */
  identity: string | null;
  area: string;
  /** Whether the numbers and the contact stand here; on a wide screen the head carries them. */
  keyDetails: boolean;
  projectName: ReadonlyMap<string, string>;
  offered: ReadonlySet<ProfileTab>;
  onOpen: (tab: ProfileTab) => void;
}) {
  const tp = useTranslations('admin.beneficiaries.profile');
  const tg = useTranslations('common.glance');
  const ts = useTranslations('applications.status');
  const locale = useLocale() as Locale;
  const count = (n: number) => ({ n, count: formatCount(n, locale) });
  const lead = (tab: ProfileTab) =>
    offered.has(tab) ? { label: tg('see'), onClick: () => onOpen(tab) } : undefined;

  const block = p.blocks?.find((b) => b.active);
  const waiting = p.corrections.filter((c) => c.status === 'submitted').length;
  const marks: ProfileMark[] = [
    ...(p.isBlocked
      ? [
          {
            id: 'blocked',
            tone: 'error' as const,
            icon: 'block' as const,
            text: tp('now.blocked'),
            detail: block ? tp('reason', { reason: block.reason }) : undefined,
            action: p.blocks ? lead('history') : undefined,
          },
        ]
      : []),
    ...(waiting > 0
      ? [
          {
            id: 'corrections',
            tone: 'warning' as const,
            icon: 'file' as const,
            text: tp('now.corrections', count(waiting)),
            action: lead('history'),
          },
        ]
      : []),
    ...(p.help?.repeatedInYear
      ? [
          {
            id: 'repeated-year',
            tone: 'warning' as const,
            icon: 'hand-heart' as const,
            text: tp('now.repeated_in_year'),
            action: lead('help'),
          },
        ]
      : []),
    ...(p.help?.repeatedInProject
      ? [
          {
            id: 'repeated-project',
            tone: 'warning' as const,
            icon: 'hand-heart' as const,
            text: tp('now.repeated_in_project'),
            action: lead('help'),
          },
        ]
      : []),
    ...(p.hasDocument === false
      ? [
          {
            id: 'no-document',
            tone: 'warning' as const,
            icon: 'id-card' as const,
            text: tp('now.no_document'),
          },
        ]
      : []),
    ...(p.mobile === null
      ? [
          {
            id: 'no-mobile',
            tone: 'info' as const,
            icon: 'phone' as const,
            text: tp('now.no_mobile'),
          },
        ]
      : []),
  ];

  const details: ContactItem[] = [
    { id: 'ben', icon: 'id-card', label: tp('ben'), value: formatBenNo(p.benNo), copy: true },
    ...(identity
      ? [{ id: 'id', icon: 'hash' as const, label: tp('nid'), value: identity, copy: true }]
      : []),
    ...(p.mobile
      ? [
          {
            id: 'mobile',
            icon: 'phone' as const,
            label: tp('mobile'),
            value: p.mobile,
            href: telLink(p.mobile),
            actionLabel: tp('call'),
            copy: true,
          },
        ]
      : []),
    ...(area
      ? [{ id: 'area', icon: 'map-pin' as const, label: tp('sections.address'), value: area }]
      : []),
  ];

  // the newest first; one not sent yet has no day and stands last
  const recent = [...(p.applications ?? [])]
    .sort((x, y) => (y.submittedAt ?? '').localeCompare(x.submittedAt ?? ''))
    .slice(0, RECENT);

  return (
    <div className="admin-profile-summary">
      <ProfileNow title={tg('now')} none={tg('nothing')} marks={marks} />
      {keyDetails && (
        <Card title={tp('summary.key_title')}>
          <ContactList items={details} />
        </Card>
      )}
      {p.applications && (
        <Card
          title={tp('summary.recent_title')}
          action={
            p.applications.length > RECENT && offered.has('help') ? (
              <Button variant="text" size="small" onClick={() => onOpen('help')}>
                {tg('all')}
              </Button>
            ) : undefined
          }
        >
          {recent.length === 0 ? (
            <p className="admin-muted">{tp('no_rows')}</p>
          ) : (
            <ul className="admin-plain-list">
              {recent.map((app) => (
                <li key={app.id}>
                  <Stack direction="row" wrap gap={2}>
                    <strong>{app.appNo ?? projectName.get(app.projectId) ?? ''}</strong>
                    {app.appNo && <span>{projectName.get(app.projectId)}</span>}
                    {app.submittedAt && (
                      <span className="admin-muted">{formatDate(app.submittedAt)}</span>
                    )}
                    <Chip tone={stateTone(app.status)}>{stateLabel(ts, app.status)}</Chip>
                  </Stack>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
