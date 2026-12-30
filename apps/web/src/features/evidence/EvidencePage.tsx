import { Card, Chip, type ColorTone, EmptyState, LinkButton, Skeleton, Text } from '@/ui';
import { Link, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import type { EvidenceApplication } from '../../offline/evidence-store';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { type EvidenceStage, isEvidenceStage } from '@css/shared';
import { useEvidenceWork, usePaidApplications } from './evidence-api';
import './evidence.css';

/** How each stage of the evidence shows as a chip. */
const STAGE_TONE: Record<EvidenceStage | 'in_work', ColorTone> = {
  payment: 'warning',
  purchase: 'info',
  verified: 'success',
  in_work: 'info',
};

/**
 * The self-reliance families of a project whose support is paid, or the tube wells of a safe
 * water project whose advance came, as the phone holds them: each with where its evidence stands
 * and the way to send it, also without network.
 */
export function EvidencePage() {
  const t = useTranslations('projects.evidence');
  const { projectId = '' } = useParams();
  const work = useEvidenceWork(projectId);
  return (
    <AccountPage title={() => t('title', work)}>
      {() => (
        <>
          <DocumentTitle title={t('title', work)} />
          <EvidenceList />
        </>
      )}
    </AccountPage>
  );
}

function EvidenceList() {
  const { projectId = '' } = useParams();
  const t = useTranslations('projects.evidence');
  const tm = useTranslations('projects.mine');
  const paid = usePaidApplications(projectId);
  const work = useEvidenceWork(projectId);
  const back = <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>;
  if (paid.isPending) return <Skeleton shape="card" />;
  const rows = paid.data ?? [];
  return (
    <div className="evidence-page">
      {back}
      <Text tone="muted">{t('intro', work)}</Text>
      {rows.length === 0 ? (
        <EmptyState icon="folder" title={t('empty', work)} />
      ) : (
        rows.map((a) => <FamilyCard key={a.id} projectId={projectId} application={a} />)
      )}
    </div>
  );
}

function FamilyCard({
  projectId,
  application: a,
}: {
  projectId: string;
  application: EvidenceApplication;
}) {
  const t = useTranslations('projects.evidence');
  // a tube well's stages are its work's: its vouchers go in while the work goes on
  const stage: EvidenceStage | 'in_work' = isEvidenceStage(a.stage)
    ? a.stage
    : a.status === 'completed' || a.status === 'closed'
      ? 'verified'
      : 'in_work';
  return (
    <Card
      title={a.beneficiaryName ?? a.appNo ?? ''}
      icon="clipboard"
      action={
        a.evidenceReturned ? (
          <Chip tone="error">{t('state.returned')}</Chip>
        ) : (
          <Chip tone={STAGE_TONE[stage]}>{t(`state.${stage}`)}</Chip>
        )
      }
    >
      <div className="evidence-stack">
        {a.appNo ? <Text tone="muted">{a.appNo}</Text> : null}
        <LinkButton
          variant={stage === 'payment' || a.evidenceReturned ? 'primary' : 'secondary'}
          to={`/my-projects/${projectId}/evidence/${a.id}`}
        >
          {stage === 'verified' ? t('read') : t('open')}
        </LinkButton>
      </div>
    </Card>
  );
}
