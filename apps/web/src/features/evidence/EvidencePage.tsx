import { Card, Chip, type ColorTone, EmptyState, LinkButton, Skeleton, Text } from '@/ui';
import { Link, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import type { ApplicationSummary } from '../../api/schemas';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import type { EvidenceStage } from '@css/shared';
import { usePaidApplications } from './evidence-api';
import './evidence.css';

/** How each stage of the evidence shows as a chip. */
const STAGE_TONE: Record<EvidenceStage, ColorTone> = {
  payment: 'warning',
  purchase: 'info',
  verified: 'success',
};

/**
 * The self-reliance families of a project whose support is paid, as the phone holds them: each
 * with where its purchase evidence stands and the way to send it, also without network.
 */
export function EvidencePage() {
  const t = useTranslations('projects.evidence');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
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
  const back = <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>;
  if (paid.isPending) return <Skeleton shape="card" />;
  const rows = paid.data ?? [];
  return (
    <div className="evidence-page">
      {back}
      <Text tone="muted">{t('intro')}</Text>
      {rows.length === 0 ? (
        <EmptyState icon="folder" title={t('empty')} />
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
  application: ApplicationSummary;
}) {
  const t = useTranslations('projects.evidence');
  const stage = a.stage as EvidenceStage;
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
