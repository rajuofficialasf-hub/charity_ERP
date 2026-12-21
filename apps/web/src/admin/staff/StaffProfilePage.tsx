import type { InvitationIssued } from '@css/shared/auth';
import { formatCount, formatDateTime } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Card,
  Chip,
  ContactList,
  DescriptionList,
  EmptyState,
  ProfileSection,
  Skeleton,
  Stack,
  Tabs,
  Text,
  type ContactItem,
  type ProfileFact,
} from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { ApiFailure } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { useMedia } from '../../lib/use-media';
import { useProfileTab } from '../../components/use-profile-tab';
import { ForbiddenContent } from '../AdminLayout';
import { mailLink, telLink } from '../contact-links';
import { PROGRAMS_KEY, programs } from '../programs/programs-api';
import { roles } from '../registrations/registrations-api';
import {
  canChangeRoles,
  canEndStaffSessions,
  canGiveWholeCountry,
  canManageExtraAreas,
  canManageOfficials,
  canSeeProjects,
  canSeeStaff,
  canSeeStaffWork,
} from '../roles';
import { VolunteerSessions } from '../volunteers/VolunteerSessions';
import { ExtraAreas } from './ExtraAreas';
import { LinkDialog } from './LinkDialog';
import { RoleChangeDialog } from './RoleChangeDialog';
import { RoleHistory } from './RoleHistory';
import { OfficialDialog } from './OfficialDialog';
import { RenewLinkDialog } from './RenewLinkDialog';
import { STAFF_KEY, type StaffDetail, staffDetail, staffDetailKey } from './staff-api';
import { PageCrumbs } from '../../components/shell/breadcrumb';
import { PersonBanner } from '../../components/PersonPhoto';
import {
  GLANCE_SIDE,
  ProfileFigures,
  ProfileGlance,
  type ProfileFigure,
  type ProfileMark,
  ProfileNow,
} from '../../components/ProfileGlance';
import { ProjectsWork } from '../../features/account/ProjectsWork';
import { projectsWorkOf } from '../../features/account/profile-api';
import { LoadError } from '../../components/LoadError';

/**
 * One official's profile at a glance, from the existing user API: the person's card, the figures of
 * their work where the viewer may see them, and four parts kept in the address. It opens on the
 * summary (what to know about the account now, the role and place, the contact); the details, the
 * work (the extra areas, the projects, the roles held) and the account with its devices follow. Editing the profile and a new
 * set-password link are for the Department Head and the Monitoring Team; the devices for those who
 * may end another person's sessions. The server checks every read and action again.
 */
export function StaffProfilePage() {
  const { me } = useAuth();
  const { userId = '' } = useParams();
  const t = useTranslations('admin.staff.profile');
  const allowed = Boolean(me && canSeeStaff(me));
  const official = useQuery({
    queryKey: staffDetailKey(userId),
    queryFn: () => staffDetail(userId),
    retry: false,
    enabled: allowed,
  });
  if (!me) return null;
  if (!allowed) return <ForbiddenContent />;
  const back = (
    <div>
      <Link to="/admin/staff">{t('back')}</Link>
    </div>
  );
  if (official.isPending) return <Skeleton count={4} />;
  // a volunteer's id answers too, but is not an official: the same as not found
  if (
    (official.error instanceof ApiFailure && official.error.status === 404) ||
    (official.data && official.data.kind !== 'staff')
  )
    return (
      <>
        {back}
        <EmptyState title={t('not_found')} />
      </>
    );
  if (official.error || !official.data)
    return (
      <>
        {back}
        <LoadError error={official.error} onRetry={() => void official.refetch()} />
      </>
    );
  return (
    <Profile
      official={official.data}
      manage={canManageOfficials(me)}
      sessions={canEndStaffSessions(me)}
      // nobody changes their own role
      changeRole={canChangeRoles(me) && me.id !== userId}
      work={canSeeStaffWork(me)}
      projectLinks={canSeeProjects(me)}
      extraAreas={
        canManageExtraAreas(me)
          ? // nobody gives an area to themselves
            { manage: me.id !== userId, wholeCountry: canGiveWholeCountry(me) }
          : null
      }
    />
  );
}

function Profile({
  official: u,
  manage,
  sessions,
  work,
  projectLinks,
  extraAreas,
  changeRole,
}: {
  official: StaffDetail;
  manage: boolean;
  sessions: boolean;
  /** The viewer may see the official's projects and the figures of their work. */
  work: boolean;
  projectLinks: boolean;
  /** The viewer reads the official's extra areas, and whether they may change them here. */
  extraAreas: { manage: boolean; wholeCountry: boolean } | null;
  /** The viewer gives the official another role: an Admin or the Head, for someone else. */
  changeRole: boolean;
}) {
  const t = useTranslations('admin.staff.profile');
  const ts = useTranslations('admin.staff');
  const td = useTranslations('admin.staff.dialog');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'edit' | 'renew' | 'role' | null>(null);
  const [link, setLink] = useState<InvitationIssued | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const programList = useQuery({ queryKey: PROGRAMS_KEY, queryFn: programs });
  const roleList = useQuery({ queryKey: ['admin', 'roles'], queryFn: roles });
  const supervisor = useQuery({
    queryKey: staffDetailKey(u.supervisorUserId ?? ''),
    queryFn: () => staffDetail(u.supervisorUserId!),
    enabled: u.supervisorUserId !== null,
    retry: false,
  });
  const none = t('none');
  const roleName = (key: string) => {
    const role = roleList.data?.find((r) => r.key === key);
    return role ? localized(role.name, locale) : key;
  };
  const program = u.homeProgramId
    ? programList.data?.find((p) => p.id === u.homeProgramId)
    : undefined;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: STAFF_KEY });
  const tr = useTranslations('admin.staff.role_change');
  const tg = useTranslations('common.glance');
  const [asked, open] = useProfileTab('summary');
  const wide = useMedia(GLANCE_SIDE);
  const figures = useWorkFigures(u.id, work);
  // the Main Admin keeps the role, and an account that waits or is closed takes no new one
  const roleChange = changeRole && !u.isSystemOwner && u.state === 'active';

  const facts: ProfileFact[] = [
    ...(u.jobId
      ? [
          {
            id: 'job',
            label: ts('column.job_id'),
            value: u.jobId,
            icon: 'id-card' as const,
            showLabel: true,
            copy: wide,
          },
        ]
      : []),
    ...(u.designation
      ? [
          {
            id: 'designation',
            label: td('designation'),
            value: u.designation,
            icon: 'briefcase' as const,
          },
        ]
      : []),
    ...(wide && u.mobile
      ? [{ id: 'mobile', label: td('mobile'), value: u.mobile, icon: 'phone' as const, copy: true }]
      : []),
    ...(wide && u.email
      ? [{ id: 'email', label: td('email'), value: u.email, icon: 'mail' as const, copy: true }]
      : []),
  ];
  const contacts: ContactItem[] = [
    ...(u.mobile
      ? [
          {
            id: 'mobile',
            icon: 'phone' as const,
            label: td('mobile'),
            value: u.mobile,
            href: telLink(u.mobile),
            actionLabel: t('call'),
            copy: true,
          },
        ]
      : []),
    ...(u.email
      ? [
          {
            id: 'email',
            icon: 'mail' as const,
            label: td('email'),
            value: u.email,
            href: mailLink(u.email),
            actionLabel: t('send_email'),
            copy: true,
          },
        ]
      : []),
  ];
  // on a narrow screen the Job ID is copied here, where the head has no band for it
  const reach: ContactItem[] = [
    ...(!wide && u.jobId
      ? [
          {
            id: 'job',
            icon: 'id-card' as const,
            label: ts('column.job_id'),
            value: u.jobId,
            copy: true,
          },
        ]
      : []),
    ...contacts,
  ];
  const stateBadge = u.awaitingPassword ? (
    <Chip tone="warning">{ts('state.awaiting')}</Chip>
  ) : (
    <Chip tone={u.state === 'active' ? 'success' : 'warning'}>{ts(`state.${u.state}`)}</Chip>
  );

  // what a reader should know about the account now
  const marks: ProfileMark[] = [
    ...(u.awaitingPassword
      ? [
          {
            id: 'awaiting',
            tone: 'warning' as const,
            icon: 'key' as const,
            text: t('now.awaiting'),
          },
        ]
      : u.state !== 'active'
        ? [
            {
              id: 'state',
              tone: (u.state === 'blocked' ? 'error' : 'warning') as 'error' | 'warning',
              icon: 'user' as const,
              text: t(`now.${u.state}`),
              action: { label: tg('see'), onClick: () => open('account') },
            },
          ]
        : []),
    ...(u.isSystemOwner
      ? [
          {
            id: 'owner',
            tone: 'info' as const,
            icon: 'user-check' as const,
            text: t('now.system_owner'),
            detail: t('now.system_owner_detail'),
          },
        ]
      : []),
  ];
  const supervisorLink = supervisor.data ? (
    <Link to={`/admin/staff/${supervisor.data.id}`}>{supervisor.data.displayName}</Link>
  ) : (
    none
  );
  const roleNames = u.roles.length > 0 ? u.roles.map(roleName).join(', ') : none;
  const lastLogin = u.lastLoginAt ? formatDateTime(u.lastLoginAt, locale) : t('never');
  const tabs = [
    {
      value: 'summary',
      label: tg('summary'),
      content: (
        <div className="admin-profile-summary">
          <ProfileNow title={tg('now')} none={tg('nothing')} marks={marks} />
          <Card title={t('sections.place')}>
            <DescriptionList
              items={[
                // a name still being read is left out, never shown as not given
                ...(roleList.isPending ? [] : [{ label: td('role'), value: roleNames }]),
                ...(u.homeProgramId && !program
                  ? []
                  : [
                      {
                        label: td('program'),
                        value: program ? localized(program.name, locale) : none,
                      },
                    ]),
                ...(u.supervisorUserId !== null && !supervisor.data
                  ? []
                  : [{ label: td('supervisor'), value: supervisorLink }]),
                { label: t('last_login'), value: lastLogin },
              ]}
            />
          </Card>
          <Card title={t('sections.contact')}>
            {reach.length > 0 ? <ContactList items={reach} /> : <Text>{none}</Text>}
          </Card>
        </div>
      ),
    },
    {
      value: 'info',
      label: t('tabs.info'),
      content: (
        <Stack gap={3}>
          <ProfileSection title={t('sections.identity')} icon="id-card">
            <DescriptionList
              columns={2}
              items={[
                { label: td('name'), value: u.displayName },
                {
                  label: ts('column.job_id'),
                  value: u.jobId ? <span lang="en">{u.jobId}</span> : ts('no_job_id'),
                },
                { label: td('designation'), value: u.designation ?? none },
                { label: td('mobile'), value: u.mobile ?? none },
                { label: td('email'), value: u.email ?? none },
              ]}
            />
          </ProfileSection>
          <ProfileSection title={t('sections.place')} icon="briefcase">
            <DescriptionList
              columns={2}
              items={[
                {
                  label: td('affiliation'),
                  value: u.affiliation ? ts(`affiliation.${u.affiliation}`) : none,
                },
                ...(u.affiliation && u.affiliation !== 'department'
                  ? [
                      {
                        label: td(
                          u.affiliation === 'foundation' ? 'unit_foundation' : 'unit_external',
                        ),
                        value: u.affiliationUnit ?? none,
                      },
                    ]
                  : []),
                {
                  label: td('program'),
                  value: program ? localized(program.name, locale) : none,
                },
                {
                  label: td('supervisor'),
                  value: supervisor.data ? (
                    <Link to={`/admin/staff/${supervisor.data.id}`}>
                      {supervisor.data.displayName}
                    </Link>
                  ) : (
                    none
                  ),
                },
                {
                  label: td('role'),
                  value: u.roles.length > 0 ? u.roles.map(roleName).join(', ') : none,
                },
              ]}
            />
          </ProfileSection>
        </Stack>
      ),
    },
    {
      value: 'work',
      label: t('tabs.work'),
      content: (
        <Stack gap={3}>
          {extraAreas && <ExtraAreas userId={u.id} name={u.displayName} {...extraAreas} />}
          {work && <WorkSection userId={u.id} projectLinks={projectLinks} />}
          <RoleHistory userId={u.id} />
        </Stack>
      ),
    },
    {
      value: 'account',
      label: t('tabs.account'),
      content: (
        <Stack gap={3}>
          <ProfileSection title={t('sections.account')} icon="key">
            <DescriptionList
              items={[
                { label: t('state'), value: stateBadge },
                {
                  label: t('last_login'),
                  value: u.lastLoginAt ? formatDateTime(u.lastLoginAt, locale) : t('never'),
                },
              ]}
            />
          </ProfileSection>
          {sessions && (
            <ProfileSection title={t('sections.devices')} icon="devices">
              <VolunteerSessions userId={u.id} canRevoke />
            </ProfileSection>
          )}
        </Stack>
      ),
    },
  ];
  const selected = tabs.find((tab) => tab.value === asked)?.value ?? 'summary';

  return (
    <Stack gap={3}>
      <DocumentTitle title={u.displayName} />
      <PageCrumbs
        items={[
          { id: 'list', label: t('back'), href: '/admin/staff' },
          { id: 'profile', label: u.displayName },
        ]}
      />
      <ProfileGlance
        person={
          <PersonBanner
            narrow={wide}
            name={u.displayName}
            fileId={u.photoFileId}
            status={
              <>
                {u.affiliation && <Chip>{ts(`affiliation.${u.affiliation}`)}</Chip>}
                {stateBadge}
                {u.isSystemOwner && <Chip tone="info">{t('system_owner')}</Chip>}
              </>
            }
            facts={facts}
            actions={
              manage || roleChange ? (
                <>
                  {manage && (
                    <Button startIcon="edit" onClick={() => setDialog('edit')}>
                      {t('edit')}
                    </Button>
                  )}
                  {roleChange && (
                    <Button
                      variant="secondary"
                      startIcon="user-check"
                      onClick={() => setDialog('role')}
                    >
                      {tr('open')}
                    </Button>
                  )}
                  {manage && u.awaitingPassword && (
                    <Button variant="secondary" startIcon="link" onClick={() => setDialog('renew')}>
                      {t('renew')}
                    </Button>
                  )}
                </>
              ) : undefined
            }
            actionsLabel={t('actions_label')}
          />
        }
      >
        {notice && (
          <Alert tone="success" onDismiss={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        <ProfileFigures items={figures} />
        <Tabs label={tg('tabs_label')} items={tabs} value={selected} onChange={open} />
      </ProfileGlance>

      {dialog === 'edit' && (
        <OfficialDialog
          official={u}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDialog(null);
            setNotice(ts('notice.saved', { name: saved.displayName }));
            refresh();
          }}
        />
      )}
      {dialog === 'renew' && (
        <RenewLinkDialog
          official={u}
          onClose={() => setDialog(null)}
          onDone={(issued) => {
            setDialog(null);
            setLink(issued);
            refresh();
          }}
        />
      )}
      {dialog === 'role' && (
        <RoleChangeDialog
          official={u}
          onClose={() => setDialog(null)}
          onChanged={() => {
            setDialog(null);
            setNotice(tr('done'));
            refresh();
          }}
        />
      )}
      {link && <LinkDialog name={u.displayName} issued={link} onClose={() => setLink(null)} />}
    </Stack>
  );
}

const workKey = (userId: string) => ['admin', 'staff', userId, 'projects-work'];

/**
 * The figures under an official's head, from the projects and the work the viewer may read: the
 * projects, and the reviews and approvals the official made. None where the read is refused or
 * every project is open to the official, so no list stands behind a count.
 */
function useWorkFigures(userId: string, enabled: boolean): ProfileFigure[] {
  const t = useTranslations('admin.staff.profile');
  const locale = useLocale() as Locale;
  const work = useQuery({
    queryKey: workKey(userId),
    queryFn: () => projectsWorkOf(userId),
    retry: false,
    enabled,
  });
  const projects = work.data?.everyProject
    ? []
    : (work.data?.years ?? []).flatMap((y) => y.projects);
  if (projects.length === 0) return [];
  const sum = (key: 'reviewed' | 'approved') =>
    formatCount(
      projects.reduce((total, project) => total + project.figures.mine[key], 0),
      locale,
    );
  return [
    {
      id: 'projects',
      label: t('figures.projects'),
      value: formatCount(new Set(projects.map((project) => project.id)).size, locale),
    },
    { id: 'reviewed', label: t('figures.reviewed'), value: sum('reviewed') },
    { id: 'approved', label: t('figures.approved'), value: sum('approved') },
  ];
}

/**
 * The official's projects by year with the figures of their work, for the two global roles and the
 * official's Program Manager; a PM outside the official's programs is answered "not found", and
 * the section is left out.
 */
function WorkSection({ userId, projectLinks }: { userId: string; projectLinks: boolean }) {
  const t = useTranslations('admin.staff.profile');
  const work = useQuery({
    queryKey: workKey(userId),
    queryFn: () => projectsWorkOf(userId),
    retry: false,
  });
  if (work.error instanceof ApiFailure && [403, 404].includes(work.error.status)) return null;
  return (
    <ProfileSection title={t('sections.work')} icon="project">
      <ProjectsWork query={work} own={false} projectLinks={projectLinks} />
    </ProfileSection>
  );
}
