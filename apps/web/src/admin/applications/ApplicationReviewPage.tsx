import { formatDateTime, isoDateInDhaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import {
  Alert,
  Button,
  Card,
  ProfileBanner,
  Skeleton,
  Stack,
  Timeline,
  type TimelineStep,
} from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { unlockRefusal, type FormField } from '@css/shared/forms';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { AnswerList } from '../../features/applications/AnswerList';
import { stateLabel as labelOf } from '../../features/applications/status';
import { FormRenderer, type Submission } from '../../features/forms/FormRenderer';
import { useAuth } from '../../lib/auth';
import { ForbiddenContent } from '../AdminLayout';
import { canSeeApplications } from '../roles';
import {
  applicationKey,
  APPLICATIONS_KEY,
  changeLog,
  identityNumberOf,
  type OfficeAction,
  officeApplication,
  officeTimeline,
  openUnlock,
  saveAnswers,
} from './applications-api';
import { BENEFICIARIES_KEY } from '../beneficiaries/beneficiaries-api';
import { HelpHistory } from '../beneficiaries/HelpHistory';
import { IdentityDialog } from '../beneficiaries/IdentityDialog';
import { ChangeLog } from './ChangeLog';
import { ApplicationFacts, ApplicationMarks } from './ApplicationFacts';
import { ReferralDialog } from './ReferralDialog';
import { DecisionBar, type DecisionNotice, useFailureText } from './DecisionBar';
import { DecisionDialog } from './DecisionDialog';
import { DistributionReport } from './DistributionReport';
import { UnlockReview } from './UnlockReview';
import { ScoreBreakdown } from './ScoreBreakdown';
import { VisitsPanel } from './VisitsPanel';
import { DaeePanel } from './DaeePanel';
import { ExamResults } from './ExamResults';
import { EvidencePanel } from './EvidencePanel';
import { ConstructionPanel } from './ConstructionPanel';
import { HouseWorkersPanel } from './HouseWorkersPanel';
import { AdvancePanel } from './AdvancePanel';
import { workOfRecord } from '../../lib/work-kind';
import { ZakatPanel } from './ZakatPanel';
import { ReviewChecklist } from './ReviewChecklist';
import { Signals } from './Signals';
import './applications.css';
import { RecordPdfButton } from '../../features/exports/RecordPdfButton';
import { LoadError } from '../../components/LoadError';

/** The office's timeline step of a field visit. */
const VISIT_STEP = 'application.visit_recorded';

/**
 * One application for the office (docs/ui/SCREENS.md, "Application review list and detail"): the
 * person and the state in a green head, the signals, the answers with the official section
 * (editable while the review runs), the steps with who took each and why, the change log, and the
 * moves the official may make now in a bar that stays at the bottom of the screen.
 */
export function ApplicationReviewPage() {
  const { me } = useAuth();
  if (!me) return null;
  if (!canSeeApplications(me)) return <ForbiddenContent />;
  return <Review />;
}

function Review() {
  const { applicationId = '' } = useParams();
  const { me } = useAuth();
  const t = useTranslations('applications.office');
  const tu = useTranslations('applications.unlock');
  const tm = useTranslations('media');
  const ti = useTranslations('applications.office.identity');
  const tv = useTranslations('applications.office.visit');
  const tw = useTranslations('construction.people');
  const th = useTranslations('construction.progress');
  const tadv = useTranslations('applications.office.advances');
  const [opening, setOpening] = useState<FormField | null>(null);
  const [referring, setReferring] = useState(false);
  const ts = useTranslations('applications.status');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [addingIdentity, setAddingIdentity] = useState(false);
  const [notice, setNotice] = useState<DecisionNotice | null>(null);
  const one = useQuery({
    queryKey: applicationKey(applicationId),
    queryFn: () => officeApplication(applicationId),
  });
  const steps = useQuery({
    queryKey: [...applicationKey(applicationId), 'timeline'],
    queryFn: () => officeTimeline(applicationId),
  });
  const changes = useQuery({
    queryKey: [...applicationKey(applicationId), 'changes'],
    queryFn: () => changeLog(applicationId),
  });
  // the record's key starts with the list's, so one invalidation reads both again
  const refresh = () => queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
  const open = useMutation({
    mutationFn: ({ field, reason }: { field: FormField; reason: string }) =>
      openUnlock(applicationId, field.fieldKey, reason),
    onSuccess: async () => {
      setOpening(null);
      setNotice({ tone: 'success', text: tu('opened') });
      await refresh();
    },
  });
  const failureText = useFailureText();
  const back = (
    <Link
      to={one.data ? `/admin/projects/${one.data.data.projectId}/applications` : '/admin/projects'}
    >
      {t('back_list')}
    </Link>
  );
  if (one.isPending) return <Skeleton shape="card" />;
  if (one.error || !one.data)
    return (
      <Stack gap={2}>
        {back}
        <LoadError error={one.error} onRetry={() => void one.refetch()} />
      </Stack>
    );
  const a = one.data.data;
  // the texts of stage by stage work name a house or a tube well
  const work = { work: workOfRecord(a)?.kind ?? 'house' };
  const etag = one.data.meta.etag ?? '';
  const may = (action: OfficeAction) => a.availableActions.includes(action);
  // the answers are the office's to edit while the review runs, and an official who may start the
  // review edits a submitted application too: the save starts it
  const editable = a.status === 'under_review' || (a.status === 'submitted' && may('review'));
  const stateLabel = (status: string) => labelOf(ts, status);
  // a field visit is a step of the office that keeps the state: the state reached last is current
  const visitStep = (e: { action: string }) => e.action === VISIT_STEP;
  const lastState = (steps.data ?? []).findLastIndex((e) => !visitStep(e));
  const timeline: TimelineStep[] = (steps.data ?? []).map((e, i) => ({
    id: e.id,
    title: visitStep(e) ? tv('timeline') : stateLabel(e.to),
    actor: e.actor?.name,
    time: formatDateTime(e.at, locale),
    comment: [e.reason, e.comment, e.message].filter(Boolean).join(' · ') || undefined,
    status: visitStep(e)
      ? 'done'
      : e.to === 'rejected'
        ? 'rejected'
        : i === lastState
          ? 'current'
          : 'done',
  }));
  // an answer that can open, and has no unlock waiting, offers it on an approved record
  const waiting = new Set((a.unlocks ?? []).map((u) => u.fieldKey));
  const unlockAction = a.mayUnlock
    ? (field: FormField) =>
        unlockRefusal(field) === null && !waiting.has(field.fieldKey) ? (
          <Button
            variant="text"
            size="small"
            startIcon="unlock"
            ariaLabel={`${tu('open')}: ${field.label[locale]}`}
            onClick={() => setOpening(field)}
          >
            {tu('open')}
          </Button>
        ) : null
    : undefined;
  const save = async ({ answers }: Submission) => {
    try {
      await saveAnswers(applicationId, etag, answers);
      setEditing(false);
      setNotice({ tone: 'success', text: t('done.saved') });
      await refresh();
    } catch (error) {
      throw new Error(failureText(error), { cause: error });
    }
  };
  return (
    <Stack gap={3}>
      <DocumentTitle title={a.appNo ?? t('title')} />
      {back}
      {notice ? (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      <ProfileBanner
        name={a.beneficiaryName ?? t('unnamed')}
        status={<ApplicationMarks application={a} />}
        facts={[{ id: 'number', label: t('number'), value: a.appNo ?? t('no_number') }]}
      />
      <Card
        title={t('facts')}
        headingLevel={2}
        action={
          <Stack direction="row" gap={2} wrap>
            <RecordPdfButton kind="application" id={a.id} />
            {a.mayReferToMedia ? (
              <Button variant="secondary" size="small" onClick={() => setReferring(true)}>
                {a.media ? tm('referral.resend') : tm('referral.action')}
              </Button>
            ) : null}
            {editable && !editing ? (
              <Button variant="text" size="small" onClick={() => setEditing(true)}>
                {t('edit_answers')}
              </Button>
            ) : null}
          </Stack>
        }
      >
        <ApplicationFacts application={a} />
      </Card>
      <Signals application={a} />
      <ReviewChecklist
        application={a}
        etag={etag}
        // the office answers while the review runs or before it starts, under the review permission
        editable={may('review') || may('send_for_approval')}
        onAnswered={refresh}
      />
      {/* the person's help by their other applications, for a role that sees their history */}
      {a.helpedBefore ? (
        <Card title={t('helped_before.title')} headingLevel={2}>
          <HelpHistory help={a.helpedBefore} none={t('helped_before.none')} />
        </Card>
      ) : null}
      {a.mayAddIdentity && a.beneficiaryId ? (
        <Alert
          tone="info"
          action={
            <Button variant="secondary" size="small" onClick={() => setAddingIdentity(true)}>
              {ti('add')}
            </Button>
          }
        >
          {ti('missing')}
        </Alert>
      ) : null}
      {addingIdentity && a.beneficiaryId ? (
        <IdentityDialog
          beneficiaryId={a.beneficiaryId}
          number={identityNumberOf(a) ?? ''}
          applicationId={a.id}
          onClose={() => setAddingIdentity(false)}
          onDone={async () => {
            setAddingIdentity(false);
            setNotice({ tone: 'success', text: ti('added') });
            await Promise.all([
              refresh(),
              queryClient.invalidateQueries({ queryKey: BENEFICIARIES_KEY }),
            ]);
          }}
        />
      ) : null}
      {a.unlocks?.length ? (
        <UnlockReview
          form={a.form}
          unlocks={a.unlocks}
          meId={me?.id ?? ''}
          onChanged={async (text) => {
            setNotice({ tone: 'success', text });
            await refresh();
          }}
        />
      ) : null}
      {a.distributionReport ? (
        <DistributionReport
          applicationId={a.id}
          report={a.distributionReport}
          decisions={a.reportDecisions ?? []}
          onDecided={async (text) => {
            setNotice({ tone: 'success', text });
            // a confirmed or set-back report changes the person's profile status too
            await Promise.all([
              refresh(),
              queryClient.invalidateQueries({ queryKey: BENEFICIARIES_KEY }),
            ]);
          }}
        />
      ) : null}
      {typeof a.totalScore === 'number' && a.scoreItems ? (
        <ScoreBreakdown total={a.totalScore} items={a.scoreItems} />
      ) : null}
      <ZakatPanel
        application={a}
        etag={etag}
        onDecided={async () => {
          setNotice({ tone: 'success', text: t('zakat.done') });
          await refresh();
        }}
      />
      <VisitsPanel
        application={a}
        etag={etag}
        onRecorded={async () => {
          setNotice({ tone: 'success', text: tv('done') });
          await Promise.all([refresh(), steps.refetch()]);
        }}
        onChanged={refresh}
        onAsked={async () => {
          setNotice({ tone: 'success', text: tv('revisit.done') });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <HouseWorkersPanel
        application={a}
        etag={etag}
        onAssigned={async () => {
          setNotice({ tone: 'success', text: tw('done', work) });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <AdvancePanel
        application={a}
        onChanged={async (step) => {
          setNotice({
            tone: 'success',
            text: tadv(
              step === 'advance' ? 'done' : `returns.${step === 'return' ? 'done' : 'cancel_done'}`,
            ),
          });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <ConstructionPanel
        application={a}
        onChanged={async (step) => {
          setNotice({ tone: 'success', text: th(`done.${step}`, work) });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <DaeePanel
        application={a}
        etag={etag}
        onAssigned={async () => {
          setNotice({ tone: 'success', text: t('daee.done') });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <ExamResults
        application={a}
        onRecorded={async () => {
          setNotice({ tone: 'success', text: t('exams.done') });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <EvidencePanel
        application={a}
        etag={etag}
        onDecided={async (step) => {
          setNotice({ tone: 'success', text: t(`evidence.done.${step}`, work) });
          await Promise.all([refresh(), steps.refetch()]);
        }}
      />
      <Card title={t('answers')} headingLevel={2}>
        {editing && editable ? (
          <FormRenderer
            definition={a.form}
            audience="official"
            today={isoDateInDhaka(new Date())}
            initialAnswers={a.answers}
            // the office's own reading compares with the nisab the assessment shows
            nisabValue={a.zakat?.nisab?.value}
            fillDefaults={false}
            layout="page"
            submitLabel={tc('action.save')}
            onSubmit={save}
          />
        ) : (
          <AnswerList
            form={a.form}
            answers={a.answers}
            action={unlockAction}
            throughVolunteer={a.hasMobile === false}
            guardianRelation={a.guardianRelationCode}
          />
        )}
      </Card>
      <Card title={t('timeline')} headingLevel={2}>
        {steps.data ? (
          <Timeline steps={timeline} showActor label={t('timeline')} />
        ) : steps.error ? (
          <LoadError error={steps.error} onRetry={() => void steps.refetch()} />
        ) : (
          <Skeleton shape="text" />
        )}
      </Card>
      <Card title={t('changes.title')} headingLevel={2}>
        {changes.data ? (
          <ChangeLog changes={changes.data} form={a.form} />
        ) : changes.error ? (
          <LoadError error={changes.error} onRetry={() => void changes.refetch()} />
        ) : (
          <Skeleton shape="text" />
        )}
      </Card>
      {referring ? (
        <ReferralDialog
          applicationId={applicationId}
          resend={Boolean(a.media)}
          onClose={() => setReferring(false)}
          onDone={async () => {
            setReferring(false);
            setNotice({ tone: 'success', text: tm('referral.sent') });
            await refresh();
          }}
        />
      ) : null}
      {opening ? (
        <DecisionDialog
          title={tu('open_title', { name: opening.label[locale] })}
          confirm={tu('open_confirm')}
          pending={open.isPending}
          error={open.error ? failureText(open.error) : null}
          onConfirm={({ reason }) => open.mutate({ field: opening, reason: reason ?? '' })}
          onClose={() => {
            open.reset();
            setOpening(null);
          }}
        />
      ) : null}
      <DecisionBar
        application={a}
        etag={etag}
        place="page"
        onNotice={setNotice}
        onChanged={refresh}
        onStale={() => one.refetch()}
        onActed={() => setEditing(false)}
        // a deleted application has no page any more; the list is where the official continues
        onDeleted={(projectId) => void navigate(`/admin/projects/${projectId}/applications`)}
      />
    </Stack>
  );
}
