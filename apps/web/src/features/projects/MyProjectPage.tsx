import { formatCount, formatDate } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Button, Card, Checkbox, Form, Icon, LinkButton, Skeleton, Stepper } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { dispatchesKey, ownDispatches } from '../distribution/distribution-api';
import { useConstructionSets } from '../construction/use-houses';
import { useIssueSets } from '../issues/use-phone-issues';
import { useDistributionSet } from '../distribution/use-today';
import { usePaidApplications } from '../evidence/evidence-api';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { ApiFailure } from '../../api/client';
import { useSchemaResolver } from '../../lib/form-schema';
import { orCached } from '../../lib/or-cached';
import { loadStore } from '../applications/use-local-records';
import {
  consent,
  MY_PROJECTS_KEY,
  myProject,
  type MyProjectDetail,
  myProjectKey,
} from './my-projects-api';
import './projects.css';

/**
 * One of the volunteer's projects. While the consent waits, the rules are read part by part (the
 * Local দায়ী part only while dawah is on), each confirmed, then the final "আমি রাজি এবং এই
 * প্রকল্পে কাজ করতে আগ্রহী"; refusing keeps the project waiting (docs/BUSINESS_RULES.md, the
 * consent to a project's rules).
 * After the consent the project's work facts show, with the team for a main volunteer. Without
 * network the phone's copy of the project opens; the rules themselves are read online only, so a
 * consent still waiting says it needs the connection.
 */
export function MyProjectPage() {
  const t = useTranslations('projects.mine');
  return <AccountPage title={() => t('title')}>{() => <ProjectView />}</AccountPage>;
}

function ProjectView() {
  const { projectId = '' } = useParams();
  const t = useTranslations('projects');
  const locale = useLocale() as Locale;
  const one = useQuery({
    queryKey: myProjectKey(projectId),
    queryFn: () =>
      orCached(
        () => myProject(projectId),
        async () => (await loadStore()).cachedProject(projectId),
      ),
  });
  const back = (
    <Link className="my-project-back" to="/my-projects">
      <Icon name="chevron-left" size={18} />
      {t('mine.back')}
    </Link>
  );
  if (one.isPending) return <Skeleton shape="card" />;
  if (one.error)
    return (
      <>
        {back}
        {/* a draft, a cancelled project or an ended assignment is not the volunteer's to see */}
        {one.error instanceof ApiFailure && one.error.status === 404 ? (
          <p>{t('mine.not_found')}</p>
        ) : (
          <LoadError error={one.error} onRetry={() => void one.refetch()} />
        )}
      </>
    );
  const p = one.data;
  return (
    <>
      <DocumentTitle title={localized(p.name, locale)} />
      {back}
      {p.consentStatus === 'pending' && p.rules.parts.length === 0 ? (
        // the phone's copy carries no rules: the consent waits for the network
        <Alert tone="info">{t('mine.consent_needs_network')}</Alert>
      ) : p.consentStatus === 'pending' ? (
        <ConsentFlow key={p.rulesVersion} project={p} />
      ) : (
        <ProjectFacts project={p} />
      )}
    </>
  );
}

function ProjectFacts({ project: p }: { project: MyProjectDetail }) {
  const t = useTranslations('projects.detail');
  const ts = useTranslations('admin.projects.volunteers.set');
  const tm = useTranslations('projects.mine');
  const tx = useTranslations('projects.expenses');
  const locale = useLocale() as Locale;
  const none = t('none');
  const applications =
    p.applicationsLeft === null
      ? t('applications_counted', { counted: formatCount(p.applicationsCounted, locale) })
      : t('applications_value', {
          counted: formatCount(p.applicationsCounted, locale),
          left: formatCount(p.applicationsLeft, locale),
        });
  const leads = p.leadsTeam;
  const name = localized(p.name, locale);
  // a closed project is kept to read: the applications, the packages and the claims, no new work
  const closed = p.status === 'closed';
  // how much of the volunteer's limit is used, for the bar under the count
  const used =
    p.perVolunteerLimit && p.perVolunteerLimit > 0
      ? Math.min(100, Math.round((p.applicationsCounted / p.perVolunteerLimit) * 100))
      : null;
  return (
    <section className="my-project" aria-labelledby="my-project-name">
      <div className="my-project-head">
        <div className="my-project-tags">
          <span className="my-project-code">{p.code}</span>
          {closed ? (
            <span className="my-project-state is-closed">{tm('closed')}</span>
          ) : (
            <span className="my-project-state">
              <Icon name="check" size={14} />
              {tm('accepted')}
            </span>
          )}
        </div>
        <h2 id="my-project-name" className="my-project-name">
          {name}
        </h2>
        {p.permissionSet ? (
          <p className="my-project-role">
            {t('set')}: <strong>{ts(p.permissionSet)}</strong>
          </p>
        ) : null}
      </div>
      {closed && <Alert tone="info">{tm('closed_note')}</Alert>}
      <div className="my-project-actions">
        {p.status === 'active' ? (
          <LinkButton
            variant="primary"
            fullWidth
            startIcon="add"
            to={`/my-projects/${p.projectId}/apply`}
          >
            {t('new_application')}
          </LinkButton>
        ) : null}
        <LinkButton
          variant="secondary"
          fullWidth
          startIcon="clipboard"
          to="/my-applications?tab=pending"
        >
          {t('my_applications')}
        </LinkButton>
        {leads && !closed ? (
          <LinkButton
            variant="secondary"
            fullWidth
            startIcon="users"
            to={`/my-projects/${p.projectId}/team`}
          >
            {t('team')}
          </LinkButton>
        ) : null}
        {closed ? (
          <ClosedDistributionLink projectId={p.projectId} />
        ) : (
          <DistributionLinks projectId={p.projectId} />
        )}
        <ConstructionLink projectId={p.projectId} />
        <EvidenceLink projectId={p.projectId} />
        <IssuesLink projectId={p.projectId} />
        {p.expenseCategories ? (
          <LinkButton
            variant="secondary"
            fullWidth
            startIcon="money"
            to={`/my-projects/${p.projectId}/expenses`}
          >
            {tx('link')}
          </LinkButton>
        ) : null}
      </div>
      <dl className="my-project-facts">
        <div className="my-project-fact is-wide">
          <dt>{t('applications')}</dt>
          <dd>{applications}</dd>
          {used !== null ? (
            <span className="my-project-bar" aria-hidden="true">
              <span style={{ width: `${used}%` }} />
            </span>
          ) : null}
        </div>
        <div className="my-project-fact is-wide">
          <dt>{t('window')}</dt>
          <dd>
            {p.applyFrom && p.applyTo
              ? `${formatDate(p.applyFrom)} – ${formatDate(p.applyTo)}`
              : none}
          </dd>
        </div>
        <div className="my-project-fact">
          <dt>{t('limit')}</dt>
          <dd>{p.perVolunteerLimit === null ? none : formatCount(p.perVolunteerLimit, locale)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Each part read, then the final agreement: the acceptance waits for all of them. */
const CONSENT_SCHEMA = z
  .object({ read: z.array(z.boolean()), agree: z.boolean() })
  .refine((v) => v.agree && v.read.every(Boolean), { message: 'validation.required' });
type ConsentFields = z.infer<typeof CONSENT_SCHEMA>;

function ConsentFlow({ project: p }: { project: MyProjectDetail }) {
  const t = useTranslations('projects.consent');
  const tp = useTranslations('admin.projects.rules_part');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const parts = p.rules.parts;
  const [step, setStep] = useState(0);
  const [refused, setRefused] = useState(false);
  const form = useForm<ConsentFields>({
    resolver: useSchemaResolver(CONSENT_SCHEMA),
    defaultValues: { read: parts.map(() => false), agree: false },
    reValidateMode: 'onSubmit',
  });
  const { read = [], agree = false } = useWatch({ control: form.control });
  const last = step === parts.length;
  const answer = useMutation({
    mutationFn: (decision: 'accepted' | 'refused') =>
      consent(p.projectId, {
        rulesVersion: p.rules.version,
        decision,
        parts: decision === 'accepted' ? parts.map((x) => x.part) : [],
      }),
    onSuccess: async (_, decision) => {
      if (decision === 'refused') setRefused(true);
      await queryClient.invalidateQueries({ queryKey: MY_PROJECTS_KEY });
    },
    onError: async (error) => {
      // the rules changed meanwhile: the new version is read from the start
      if (error instanceof ApiFailure && error.code === 'project.rules_changed')
        await queryClient.invalidateQueries({ queryKey: myProjectKey(p.projectId) });
    },
  });
  const changed =
    answer.error instanceof ApiFailure && answer.error.code === 'project.rules_changed';
  const ready = agree && read.every(Boolean);
  // the acceptance button's own path: on the last step, everything confirmed, one answer at a time
  const accept = () => {
    if (last && ready && !answer.isPending) answer.mutate('accepted');
  };
  const labels = [...parts.map((x) => tp(x.part)), t('final')];
  return (
    <section className="my-consent" aria-labelledby="consent-title">
      <h2 id="consent-title">{t('title', { name: localized(p.name, locale) })}</h2>
      <Stepper label={t('steps')} steps={labels} current={step} />
      {refused && <Alert tone="info">{t('refused')}</Alert>}
      {changed && <Alert tone="warning">{t('changed')}</Alert>}
      <Form
        form={form}
        onSubmit={accept}
        label={t('title', { name: localized(p.name, locale) })}
        error={answer.error instanceof ApiFailure && !changed ? answer.error.message : undefined}
      >
        {!last ? (
          <Card title={labels[step]!} headingLevel={2}>
            <p className="my-consent-text">{localized(parts[step]!.text, locale)}</p>
            <Controller
              // one box per step, each keeping its own tick
              key={step}
              control={form.control}
              name={`read.${step}`}
              render={({ field }) => (
                <Checkbox label={t('read')} checked={field.value} onChange={field.onChange} />
              )}
            />
          </Card>
        ) : (
          <Card title={t('final')} headingLevel={2}>
            <Controller
              control={form.control}
              name="agree"
              render={({ field }) => (
                <Checkbox label={t('agree')} checked={field.value} onChange={field.onChange} />
              )}
            />
          </Card>
        )}
      </Form>
      <div className="my-consent-actions">
        {step > 0 && (
          <Button variant="secondary" onClick={() => setStep(step - 1)}>
            {t('back')}
          </Button>
        )}
        <Button
          variant="text"
          onClick={() => answer.mutate('refused')}
          // one answer at a time: a second tap never sends the opposite decision
          disabled={answer.isPending}
          loading={answer.isPending && answer.variables === 'refused'}
        >
          {t('refuse')}
        </Button>
        {!last ? (
          <Button onClick={() => setStep(step + 1)} disabled={!read[step]}>
            {t('next')}
          </Button>
        ) : (
          <Button
            onClick={() => void form.handleSubmit(accept)()}
            disabled={answer.isPending || !ready}
            loading={answer.isPending && answer.variables === 'accepted'}
          >
            {t('accept')}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * The packages and today's distribution, on a distribution project whose data set the phone
 * holds: the set reaches only a volunteer who may record a row there.
 */
function DistributionLinks({ projectId }: { projectId: string }) {
  const t = useTranslations('distribution.links');
  const set = useDistributionSet(projectId);
  if (!set.data) return null;
  return (
    <>
      <LinkButton
        variant="secondary"
        fullWidth
        startIcon="package"
        to={`/my-projects/${projectId}/receive`}
      >
        {t('receive')}
      </LinkButton>
      <LinkButton
        variant="primary"
        fullWidth
        startIcon="check"
        to={`/my-projects/${projectId}/distribution`}
      >
        {t('today')}
      </LinkButton>
    </>
  );
}

/** Today's construction, while the phone holds a house of the project for this volunteer. */
function ConstructionLink({ projectId }: { projectId: string }) {
  const t = useTranslations('construction.today');
  const sets = useConstructionSets();
  if (!sets.data?.some((s) => s.projectId === projectId && s.houses.length > 0)) return null;
  return (
    <LinkButton
      variant="primary"
      fullWidth
      startIcon="home"
      to={`/my-projects/${projectId}/construction`}
    >
      {t('title')}
    </LinkButton>
  );
}

/** The problems of the project, where the volunteer may tell one. */
function IssuesLink({ projectId }: { projectId: string }) {
  const t = useTranslations('issues.phone');
  const sets = useIssueSets();
  if (!sets.data?.some((s) => s.projectId === projectId)) return null;
  return (
    <LinkButton
      variant="secondary"
      fullWidth
      startIcon="warning"
      to={`/my-projects/${projectId}/issues`}
    >
      {t('link')}
    </LinkButton>
  );
}

/**
 * The purchase evidence of the self-reliance families, once the phone holds a family of the
 * project whose support is paid.
 */
function EvidenceLink({ projectId }: { projectId: string }) {
  const t = useTranslations('projects.evidence');
  const paid = usePaidApplications(projectId);
  if (!paid.data?.length) return null;
  return (
    <LinkButton
      variant="secondary"
      fullWidth
      startIcon="camera"
      to={`/my-projects/${projectId}/evidence`}
    >
      {t('link')}
    </LinkButton>
  );
}

/**
 * The packages of a closed project, to read: the phone no longer holds its data set, so the link
 * shows once the server lists a package sent to the volunteer.
 */
function ClosedDistributionLink({ projectId }: { projectId: string }) {
  const t = useTranslations('distribution.links');
  // the same key and shape as the packages page, which then opens from this read
  const sent = useQuery({
    queryKey: dispatchesKey(projectId),
    queryFn: async () => ({ dispatches: await ownDispatches(projectId), fromPhone: false }),
  });
  if (!sent.data?.dispatches.length) return null;
  return (
    <LinkButton
      variant="secondary"
      fullWidth
      startIcon="package"
      to={`/my-projects/${projectId}/receive`}
    >
      {t('receive')}
    </LinkButton>
  );
}
