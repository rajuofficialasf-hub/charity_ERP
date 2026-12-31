import { formatDate, formatDateTime } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { PERMISSION_SETS, type PermissionSet } from '@css/shared/projects';
import {
  Alert,
  Chip,
  ContactList,
  DescriptionList,
  EmptyState,
  Icon,
  ProfileSection,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Timeline,
  type ColorTone,
  type ExtendedIconName,
  type ProfileFact,
  type TimelineStep,
} from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { AddressNames } from '../../components/AddressNames';
import { DocumentTitle } from '../../components/DocumentTitle';
import { useFileDataUrl } from '../../components/FileImage';
import { PersonBanner } from '../../components/PersonPhoto';
import { GLANCE_SIDE, ProfileFigures, ProfileGlance } from '../../components/ProfileGlance';
import {
  CourierAddressText,
  EducationText,
  PermanentAddressText,
  ProfessionText,
  SkillsText,
} from '../../features/account/DetailValues';
import { FIELD_LABEL, type RequestField } from '../../features/account/profile-api';
import { ApiFailure } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { hasComponent } from '../../lib/components-on';
import { useMedia } from '../../lib/use-media';
import { useProfileTab } from '../../components/use-profile-tab';
import { ForbiddenContent } from '../AdminLayout';
import { BlocklistAction } from '../registrations/Blocklist';
import {
  detailKey,
  LIST_KEY,
  registrationDetail,
  type RegistrationDetailView,
} from '../registrations/registrations-api';
import { VolunteerDecisions } from '../registrations/VolunteerDecisions';
import {
  canAllocateAnimals,
  canDeallocateAnimals,
  canSeeVolunteers,
  canTransferApplications,
} from '../roles';
import { AnimalAllocation } from './AnimalAllocation';
import {
  profileKey,
  type VolunteerProfile,
  volunteerProfile,
  VOLUNTEERS_KEY,
} from './volunteers-api';
import { GenderAction } from './GenderAction';
import { VolunteerSessions } from './VolunteerSessions';
import { useVolunteerContacts, useVolunteerFigures, VolunteerSummary } from './VolunteerSummary';
import { PageCrumbs } from '../../components/shell/breadcrumb';
import { LoadError } from '../../components/LoadError';
import { OpenablePhoto } from '../../features/photos/OpenablePhoto';
import { PhotoViewerDialog } from '../../features/photos/PhotoViewerDialog';

/**
 * One volunteer for an official, at a glance: the person's card, a few figures, and the profile by
 * tab, opening on a summary (what to know now, the ways to reach the person, the newest projects and
 * the team). A pending registration the caller decides on keeps the layout of a review: the head
 * with the key facts and the decisions (approve, ask for a correction, reject), then its details
 * beside the documents, the contact and its correction requests. The server sends only what the caller may see (an absent NID or bank detail
 * is "not shown to you", never empty, and never a chip) and says which actions the caller may take;
 * a button appears only for those.
 */
export function VolunteerProfilePage() {
  const { me } = useAuth();
  const { volunteerId = '' } = useParams();
  const t = useTranslations('admin.volunteers.profile');
  const profile = useQuery({
    queryKey: profileKey(volunteerId),
    queryFn: () => volunteerProfile(volunteerId),
    retry: false,
    // a caller without the tab is shown the refusal without asking the server
    enabled: !!me && canSeeVolunteers(me),
  });
  if (!me) return null;
  if (!canSeeVolunteers(me)) return <ForbiddenContent />;
  const back = (
    <div>
      <Link to="/admin/volunteers">{t('back')}</Link>
    </div>
  );
  if (profile.isPending) return <Skeleton count={4} />;
  if (profile.error instanceof ApiFailure && profile.error.status === 404)
    return (
      <>
        {back}
        <EmptyState title={t('not_found')} />
      </>
    );
  if (profile.error || !profile.data)
    return (
      <>
        {back}
        <LoadError error={profile.error} onRetry={() => void profile.refetch()} />
      </>
    );
  const p = profile.data;
  return p.state === 'pending' && p.actions.review ? (
    <PendingProfile profile={p} />
  ) : (
    <Profile profile={p} />
  );
}

/** A pending registration the caller decides on: the registration's details and its corrections. */
function PendingProfile({ profile: p }: { profile: VolunteerProfile }) {
  const t = useTranslations('admin.registrations');
  const reg = useQuery({
    queryKey: detailKey(p.userId),
    queryFn: () => registrationDetail(p.userId),
    retry: false,
  });
  if (reg.isPending) return <Skeleton count={4} />;
  if (reg.error instanceof ApiFailure && reg.error.status === 404)
    return <EmptyState title={t('not_found')} />;
  if (reg.error || !reg.data)
    // the profile still shows (and its block and devices); the decisions wait for the registration
    return (
      <Stack gap={3}>
        <LoadError error={reg.error} onRetry={() => void reg.refetch()} />
        <Profile profile={p} />
      </Stack>
    );
  return <Profile profile={p} registration={reg.data} />;
}

type View = VolunteerProfile & { volunteeringArea: string | null; tshirtSize: string | null };

/** The registration's answers over the profile's, so the review shows what was submitted. */
function merged(p: VolunteerProfile, r?: RegistrationDetailView): View {
  if (!r?.volunteer) return p;
  const { referenceVolunteerId: _reference, ...answers } = r.volunteer;
  return {
    ...p,
    ...answers,
    id: p.id,
    type: p.type,
    mobile: r.mobile,
    email: r.email,
    registeredAt: r.submittedAt,
  } as View;
}

function Profile({
  profile,
  registration,
}: {
  profile: VolunteerProfile;
  registration?: RegistrationDetailView;
}) {
  const t = useTranslations('admin.volunteers.profile');
  const tv = useTranslations('admin.volunteers');
  const tr = useTranslations('admin.registrations');
  const tf = useTranslations('registration');
  const tg = useTranslations('common.glance');
  const wide = useMedia(GLANCE_SIDE);
  const figures = useVolunteerFigures(profile);
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const p = merged(profile, registration);
  const changed = (message: string) => {
    setNotice(message);
    void queryClient.invalidateQueries({ queryKey: VOLUNTEERS_KEY });
    // a block or a correction changes the pending registration and its list too
    void queryClient.invalidateQueries({ queryKey: detailKey(p.userId) });
    void queryClient.invalidateQueries({ queryKey: LIST_KEY });
  };
  const pending = registration !== undefined;
  const inCorrection = registration?.status === 'in_correction';
  const blocked = registration ? registration.blocklisted : p.blocklist.blocked;

  const facts: ProfileFact[] = [
    ...(p.nid
      ? [
          {
            id: 'nid',
            label: tf('form.nid'),
            value: p.nid,
            icon: 'hash' as const,
            showLabel: true,
            copy: true,
          },
        ]
      : []),
    ...(p.mobile
      ? [
          {
            id: 'mobile',
            label: tf('form.mobile'),
            value: p.mobile,
            icon: 'phone' as const,
            copy: true,
          },
        ]
      : []),
  ];

  const status = (
    <>
      <Chip>{tf(`form.types.${p.type}`)}</Chip>
      {pending ? (
        <Chip tone="warning">
          {tr(`status.${inCorrection ? 'in_correction' : 'awaiting_review'}`)}
        </Chip>
      ) : (
        // a registration turned down reads as rejected, not as a closed account
        <Chip tone={stateTone(p)}>{tv(p.rejected ? 'state.rejected' : `state.${p.state}`)}</Chip>
      )}
      {blocked && <Chip tone="error">{tv('blocklisted')}</Chip>}
    </>
  );

  const actions = (
    <>
      {registration && (
        <VolunteerDecisions
          userId={p.userId}
          name={p.displayName}
          inCorrection={inCorrection}
          blocklisted={registration.blocklisted}
          allowed={p.actions}
          finishedTo="/admin/volunteers?state=pending"
          onChanged={changed}
        />
      )}
      {p.actions.setGender && (
        <GenderAction volunteerId={p.id} name={p.displayName} gender={p.gender} onDone={changed} />
      )}
      {(p.actions.block || p.actions.unblock) && (
        <BlocklistAction
          danger
          volunteerId={p.id}
          name={p.displayName}
          blocked={blocked}
          onDone={changed}
        />
      )}
    </>
  );
  const hasActions =
    Boolean(registration) || p.actions.block || p.actions.unblock || p.actions.setGender;

  // a registration under review opens on its details
  const first = pending ? 'info' : 'summary';
  const [asked, open] = useProfileTab(first);
  const tabs = [
    // a registration under review opens on its details, with no summary before them
    ...(pending
      ? []
      : [
          {
            value: 'summary',
            label: tg('summary'),
            content: <VolunteerSummary profile={p} identity={!wide} onOpen={open} />,
          },
        ]),
    {
      value: 'info',
      label: t('tabs.info'),
      content: <InfoTab view={p} registration={registration} aside={pending} />,
    },
    { value: 'documents', label: t('tabs.documents'), content: <DocumentsTab view={p} /> },
    { value: 'work', label: t('tabs.work'), content: <WorkTab view={p} /> },
    {
      value: 'history',
      label: t('tabs.history'),
      content: <HistoryTab view={p} registration={registration} />,
    },
    ...(p.actions.viewSessions
      ? [
          {
            value: 'devices',
            label: t('tabs.devices'),
            content: <VolunteerSessions userId={p.userId} canRevoke={p.actions.revokeSessions} />,
          },
        ]
      : []),
  ];
  const selected = tabs.find((tab) => tab.value === asked)?.value ?? first;

  // a profile's head stays short on a narrow screen: the summary holds the numbers with their copy
  const banner = (
    <PersonBanner
      narrow={wide && !pending}
      name={p.displayName}
      fileId={p.photoFileId}
      status={status}
      facts={wide || pending ? facts : undefined}
      actions={hasActions ? actions : undefined}
      actionsLabel={t('actions_label')}
    />
  );
  const alerts = (
    <>
      {notice && (
        <Alert tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {pending && registration?.blocklisted && <Alert tone="error">{tr('blocklisted')}</Alert>}
    </>
  );
  const parts = <Tabs label={t('tabs_label')} items={tabs} value={selected} onChange={open} />;

  return (
    <Stack gap={pending ? 4 : 3}>
      <DocumentTitle title={p.displayName} />
      <PageCrumbs
        items={[
          {
            id: 'list',
            label: t('back'),
            href: pending ? '/admin/volunteers?state=pending' : '/admin/volunteers',
          },
          { id: 'profile', label: p.displayName },
        ]}
      />
      {pending ? (
        <>
          {banner}
          {alerts}
          {parts}
        </>
      ) : (
        <ProfileGlance person={banner}>
          {alerts}
          <ProfileFigures items={figures} />
          {parts}
        </ProfileGlance>
      )}
    </Stack>
  );
}

interface DocumentSlot {
  id: string;
  label: string;
  fileId: string | null | undefined;
  /** False when the server left the file out for this caller (the NID pages). */
  visible: boolean;
}

/** The photo and the NID pages; the NID pages are visible only with the identity class. */
function useDocumentSlots(view: View): DocumentSlot[] {
  const tf = useTranslations('registration.form');
  return [
    { id: 'photo', label: tf('photo'), fileId: view.photoFileId, visible: true },
    {
      id: 'nid',
      label: tf('nid_photo'),
      fileId: view.nidPhotoFileId,
      visible: 'nidPhotoFileId' in view,
    },
    {
      id: 'nid_back',
      label: tf('nid_photo_back'),
      fileId: view.nidPhotoBackFileId,
      visible: 'nidPhotoBackFileId' in view,
    },
  ];
}

/** The documents at the top of the profile's side: a thumbnail each, opened larger in a dialog. */
function DocumentStrip({ view }: { view: View }) {
  const t = useTranslations('admin.volunteers.profile');
  const [open, setOpen] = useState<number | null>(null);
  const slots = useDocumentSlots(view).filter((slot) => slot.visible);
  // the documents the viewer moves between: those with a photo, in their order
  const photos = slots.flatMap((slot) =>
    slot.fileId ? [{ fileId: slot.fileId, alt: slot.label }] : [],
  );
  return (
    <ProfileSection title={t('documents_title', { count: slots.length })} icon="gallery">
      <ul className="admin-docs-list">
        {slots.map((slot) => (
          <li key={slot.id}>
            {slot.fileId ? (
              <Thumb
                fileId={slot.fileId}
                label={slot.label}
                onOpen={(fileId) => setOpen(photos.findIndex((p) => p.fileId === fileId))}
              />
            ) : (
              <span className="admin-doc-thumb is-empty">{t('no_photo')}</span>
            )}
            <span className="admin-doc-label">{slot.label}</span>
          </li>
        ))}
      </ul>
      <PhotoViewerDialog
        open={open !== null}
        onClose={() => setOpen(null)}
        photos={photos}
        start={open ?? 0}
        title={t('documents_title', { count: slots.length })}
      />
    </ProfileSection>
  );
}

/** A document's thumbnail that opens it larger; a file that failed to load says so instead. */
function Thumb({
  fileId,
  label,
  onOpen,
}: {
  fileId: string;
  label: string;
  onOpen: (fileId: string) => void;
}) {
  const t = useTranslations('admin.volunteers.profile');
  const file = useFileDataUrl(fileId);
  if (file.error) return <span className="admin-doc-thumb is-empty">{t('photo_failed')}</span>;
  return (
    <button type="button" className="admin-doc-thumb" onClick={() => onOpen(fileId)}>
      {file.data ? <img src={file.data} alt="" /> : <Skeleton shape="card" />}
      <span className="admin-doc-zoom" aria-hidden="true">
        <Icon name="zoom-in" size={16} />
      </span>
      <span className="app-sr-only">{t('view_document', { name: label })}</span>
    </button>
  );
}

/**
 * The details of a volunteer. A registration under review reads them beside its documents, the
 * contact and its way so far; a profile keeps those in the summary and in their own parts.
 */
function InfoTab({
  view: p,
  registration,
  aside,
}: {
  view: View;
  registration?: RegistrationDetailView;
  aside: boolean;
}) {
  const t = useTranslations('admin.volunteers.profile');
  const tf = useTranslations('registration');
  // a missing answer reads quieter than a given one
  const empty = <span className="admin-blank">{tf('profile.empty')}</span>;
  const hidden = t('hidden');
  const items = (rows: [string, ReactNode, ExtendedIconName?][]) =>
    rows.map(([label, value, icon]) => ({ label, value, icon }));
  const contacts = useVolunteerContacts(p);
  const sections = (
    <>
      <ProfileSection title={t('personal')} icon="user">
        <DescriptionList
          columns={2}
          items={items([
            [tf('form.father_name'), p.fatherName, 'user'],
            [tf('form.mother_name'), p.motherName, 'user'],
            [tf('form.gender'), p.gender ? tf(`lists.gender.${p.gender}`) : empty, 'user'],
            [tf('form.nid'), p.nid ?? hidden, 'hash'],
            [
              tf('form.date_of_birth'),
              p.dateOfBirth === undefined
                ? hidden
                : p.dateOfBirth
                  ? formatDate(p.dateOfBirth)
                  : empty,
              'calendar',
            ],
            [
              tf('form.blood_group'),
              p.bloodGroup === undefined ? hidden : (p.bloodGroup ?? empty),
              'water',
            ],
            [tf('form.mobile'), p.mobile ?? empty, 'phone'],
            [tf('form.email'), p.email ?? empty, 'mail'],
            [tf('form.whatsapp'), p.whatsapp ?? empty, 'message'],
            [tf('form.facebook'), p.facebookId ?? empty, 'globe'],
            [
              tf('form.volunteering_area'),
              p.volunteeringArea
                ? tf(`lists.volunteering_area.${p.volunteeringArea as 'anywhere'}`)
                : empty,
              'map-pin',
            ],
            [tf('form.tshirt_size'), p.tshirtSize ?? empty],
            [t('registered'), formatDate(p.registeredAt)],
            ...(registration
              ? []
              : [
                  [t('approved'), p.approvedAt ? formatDate(p.approvedAt) : empty] as [
                    string,
                    ReactNode,
                  ],
                ]),
          ])}
        />
      </ProfileSection>
      <ProfileSection title={t('sections.address')} icon="map-pin">
        <DescriptionList
          columns={2}
          items={[
            { label: tf('form.address'), value: <AddressNames address={p} /> },
            { label: tf('form.address_line'), value: p.addressLine ?? empty },
            {
              label: tf('form.address_permanent'),
              value: <PermanentAddressText address={p.permanentAddress} />,
            },
            {
              label: tf('form.courier_address'),
              value: <CourierAddressText address={p.courierAddress} />,
            },
          ]}
        />
      </ProfileSection>
      <ProfileSection title={t('education_skills')} icon="education">
        <DescriptionList
          columns={2}
          items={[
            {
              label: tf('form.education_group'),
              value: <EducationText education={p.educationDetails} />,
            },
            ...(p.education ? [{ label: tf('form.education'), value: p.education }] : []),
            {
              label: tf('form.skills'),
              value: (
                <SkillsText
                  interestAreas={p.interestAreas}
                  vehicle={p.vehicle}
                  canSwim={p.canSwim}
                  availability={p.availability}
                  emergencyFullTime={p.emergencyFullTime}
                />
              ),
            },
          ]}
        />
      </ProfileSection>
      <ProfileSection title={t('work_section')} icon="briefcase">
        <DescriptionList
          columns={2}
          items={[
            {
              label: tf('form.profession_group'),
              value: <ProfessionText profession={p.profession} details={p.professionDetails} />,
            },
            ...(p.experience ? [{ label: tf('form.experience'), value: p.experience }] : []),
            ...(p.workDescription
              ? [{ label: tf('form.work_description'), value: p.workDescription }]
              : []),
            { label: tf('form.previous_projects'), value: p.previousProjects ?? empty },
          ]}
        />
      </ProfileSection>
      <ProfileSection title={t('sections.bank')} icon="building" defaultOpen={false}>
        {p.bank ? (
          <DescriptionList
            columns={2}
            items={[
              { label: tf('form.bank_name'), value: p.bank.bankName ?? empty },
              { label: tf('form.account_name'), value: p.bank.accountName ?? empty },
              { label: tf('form.account_number'), value: p.bank.accountNumber ?? empty },
              { label: tf('form.branch_name'), value: p.bank.branchName ?? empty },
              { label: tf('form.routing_number'), value: p.bank.routingNumber ?? empty },
            ]}
          />
        ) : (
          <Text>{hidden}</Text>
        )}
      </ProfileSection>
    </>
  );
  if (!aside) return <Stack gap={3}>{sections}</Stack>;
  return (
    <div className="admin-profile-grid">
      <Stack gap={3}>{sections}</Stack>
      <aside className="admin-profile-side">
        <DocumentStrip view={p} />
        <ProfileSection title={t('contact')} icon="phone">
          {contacts.length > 0 ? <ContactList items={contacts} /> : <Text>{empty}</Text>}
        </ProfileSection>
        <ProfileSection title={t('history_title')} icon="calendar">
          <RegistrationTimeline view={p} registration={registration} />
        </ProfileSection>
      </aside>
    </div>
  );
}

/** The registration's way so far: submitted, the corrections asked, the decision, a block. */
function RegistrationTimeline({
  view: p,
  registration,
}: {
  view: View;
  registration?: RegistrationDetailView;
}) {
  const t = useTranslations('admin.volunteers.profile');
  const tr = useTranslations('admin.registrations');
  const tf = useTranslations('registration');
  const locale = useLocale() as Locale;
  const steps: TimelineStep[] = [
    {
      id: 'submitted',
      title: t('history.submitted'),
      time: formatDateTime(p.registeredAt, locale),
      status: 'done',
    },
    ...(registration?.corrections ?? []).map((c): TimelineStep => ({
      id: c.id,
      title: t('history.correction', {
        field: c.field in FIELD_LABEL ? tf(FIELD_LABEL[c.field as RequestField]) : c.field,
      }),
      // who asked and when, then where it stands and the note
      ...(c.requestedAt ? { time: formatDateTime(c.requestedAt, locale) } : {}),
      comment: [
        c.requestedByName ? t('history.asked_by', { name: c.requestedByName }) : null,
        tr(`corrections.status.${c.status}`),
        c.note,
      ]
        .filter(Boolean)
        .join(' · '),
      status: c.status === 'open' ? 'current' : 'done',
    })),
    ...(registration
      ? [
          {
            id: 'decision',
            title: t('history.awaiting'),
            status: registration.status === 'in_correction' ? 'upcoming' : 'current',
          } satisfies TimelineStep,
        ]
      : p.approvedAt
        ? [
            {
              id: 'decision',
              title: t('history.approved'),
              time: formatDateTime(p.approvedAt, locale),
              status: 'done',
            } satisfies TimelineStep,
          ]
        : []),
    ...(p.rejected
      ? [
          {
            id: 'rejected',
            title: t('history.rejected'),
            time: formatDateTime(p.rejected.at, locale),
            comment: [
              p.rejected.by ? t('history.rejected_by', { name: p.rejected.by.name }) : null,
              p.rejected.reason,
            ]
              .filter(Boolean)
              .join(' · '),
            status: 'rejected' as const,
          } satisfies TimelineStep,
        ]
      : []),
    ...(p.blocklist.blocked
      ? [
          {
            id: 'blocked',
            title: t('history.blocked'),
            time: p.blocklist.blockedAt ? formatDateTime(p.blocklist.blockedAt, locale) : undefined,
            comment: p.blocklist.reason,
            status: 'rejected' as const,
          },
        ]
      : []),
  ];
  return <Timeline label={t('history_title')} steps={steps} />;
}

/** The colour of a volunteer's state: a rejection apart from a closed account. */
function stateTone(p: View): ColorTone {
  if (p.rejected) return 'error';
  if (p.state === 'active') return 'success';
  if (p.state === 'pending') return 'info';
  return 'warning';
}

function DocumentsTab({ view }: { view: View }) {
  const t = useTranslations('admin.volunteers.profile');
  const slots = useDocumentSlots(view);
  // the documents the viewer moves between: those the reader may see, with a photo
  const photos = slots.flatMap((slot) =>
    slot.visible && slot.fileId ? [{ fileId: slot.fileId, alt: slot.label }] : [],
  );
  return (
    <div className="admin-photos">
      {slots.map((slot) => (
        <figure className="admin-photo" key={slot.id}>
          <figcaption>{slot.label}</figcaption>
          {!slot.visible ? (
            <span>{t('hidden')}</span>
          ) : slot.fileId ? (
            <OpenablePhoto
              photos={photos}
              index={photos.findIndex((photo) => photo.fileId === slot.fileId)}
            />
          ) : (
            <span>{t('no_photo')}</span>
          )}
        </figure>
      ))}
    </div>
  );
}

const isPermissionSet = (set: string): set is PermissionSet =>
  (PERMISSION_SETS as readonly string[]).includes(set);

function WorkTab({ view: p }: { view: View }) {
  const { me } = useAuth();
  const transfers = Boolean(me && canTransferApplications(me));
  const t = useTranslations('admin.volunteers.profile');
  const tf = useTranslations('registration');
  const ts = useTranslations('admin.projects.volunteers.set');
  const locale = useLocale() as Locale;
  const empty = tf('profile.empty');
  return (
    <Stack gap={3}>
      <ProfileSection title={t('sections.projects')} icon="briefcase">
        {p.projects.length === 0 ? (
          <p className="admin-muted">{t('no_projects')}</p>
        ) : (
          <ul className="admin-plain-list">
            {p.projects.map((project) => (
              <li key={project.id}>
                <Stack direction="row" wrap align="center" gap={2}>
                  <strong>{locale === 'en' ? project.nameEn : project.nameBn}</strong>
                  <span className="admin-muted">{project.year}</span>
                  <span>
                    {t('permission_set')}:{' '}
                    {isPermissionSet(project.permissionSet)
                      ? ts(project.permissionSet)
                      : project.permissionSet}
                  </span>
                  {project.isPaid && <Chip tone="info">{t('paid')}</Chip>}
                  {transfers ? (
                    <Link to={`/admin/projects/${project.id}/transfer?from=${p.id}`}>
                      {t('transfer')}
                    </Link>
                  ) : null}
                </Stack>
              </li>
            ))}
          </ul>
        )}
      </ProfileSection>
      {/* the animals of each session with donors and animals the volunteer works on, given here */}
      {me && canAllocateAnimals(me)
        ? p.projects
            .filter((project) => hasComponent(project, 'donors_animals'))
            .map((project) => (
              <AnimalAllocation
                key={project.id}
                projectId={project.id}
                projectName={locale === 'en' ? project.nameEn : project.nameBn}
                userId={p.userId}
                volunteerName={p.displayName}
                area={{
                  divisionId: p.divisionId,
                  districtId: p.districtId,
                  upazilaId: p.upazilaId,
                  unionId: p.unionId,
                }}
                mayDeallocate={canDeallocateAnimals(me)}
              />
            ))
        : null}
      <ProfileSection title={t('sections.team')} icon="user">
        {p.team.length === 0 ? (
          <p className="admin-muted">{t('no_team')}</p>
        ) : (
          <ul className="admin-plain-list">
            {p.team.map((m) => (
              <li key={m.id}>
                <Link to={`/admin/volunteers/${m.id}`}>{m.displayName}</Link>
              </li>
            ))}
          </ul>
        )}
      </ProfileSection>
      <ProfileSection title={t('sections.summary')}>
        <p className="admin-muted">{t('summary_later')}</p>
      </ProfileSection>
      {'category' in p && (
        <ProfileSection title={t('sections.ratings')}>
          <DescriptionList
            items={[
              {
                label: t('category'),
                value:
                  [p.category, p.inactiveFlag ? t('inactive') : null].filter(Boolean).join(' · ') ||
                  empty,
              },
            ]}
          />
          {p.ratings?.length === 0 && <p className="admin-muted">{t('no_ratings')}</p>}
        </ProfileSection>
      )}
    </Stack>
  );
}

function HistoryTab({
  view: p,
  registration,
}: {
  view: View;
  registration?: RegistrationDetailView;
}) {
  const t = useTranslations('admin.volunteers.profile');
  return (
    <Stack gap={3}>
      <ProfileSection title={t('history_title')} icon="calendar">
        <RegistrationTimeline view={p} registration={registration} />
      </ProfileSection>
      <ProfileSection title={t('sections.blocklist')} icon="block">
        <Stack gap={2}>
          <Text>
            {p.blocklist.blocked && p.blocklist.blockedAt
              ? t('blocked_since', { date: formatDate(p.blocklist.blockedAt) })
              : t('not_blocked')}
          </Text>
          {p.blocklist.reason && (
            <Text>
              {t('reason')}: {p.blocklist.reason}
            </Text>
          )}
        </Stack>
      </ProfileSection>
    </Stack>
  );
}
