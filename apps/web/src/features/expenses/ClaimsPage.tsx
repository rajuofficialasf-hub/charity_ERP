import { formatCount, formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, EmptyState, LinkButton, Skeleton, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useOnline } from '../../components/shell/use-online';
import { myProject, myProjectKey } from '../projects/my-projects-api';
import { taka } from './amounts';
import {
  type Claim,
  CLAIM_TONE,
  ownClaimKey,
  ownClaims,
  ownClaimsKey,
  startClaim,
} from './expenses-api';
import './expenses.css';

/**
 * A volunteer's expense claims on one project, newest first, each with its state and total, and
 * the start of a new one. A claim is written online only: it waits for no outbox.
 */
export function ClaimsPage() {
  const t = useTranslations('projects.expenses');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <ClaimsView />
        </>
      )}
    </AccountPage>
  );
}

function ClaimsView() {
  const { projectId = '' } = useParams();
  const t = useTranslations('projects.expenses');
  const tm = useTranslations('projects.mine');
  const te = useTranslations('common.state.error');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const project = useQuery({
    queryKey: myProjectKey(projectId),
    queryFn: () => myProject(projectId),
  });
  const claims = useQuery({
    queryKey: ownClaimsKey(projectId),
    queryFn: () => ownClaims(projectId),
  });
  const open = (claimId: string) => navigate(`/my-projects/${projectId}/expenses/${claimId}`);
  const start = useMutation({
    mutationFn: () => startClaim(projectId),
    onSuccess: (claim) => {
      queryClient.setQueryData(ownClaimKey(claim.id), claim);
      void queryClient.invalidateQueries({ queryKey: ownClaimsKey(projectId) });
      void open(claim.id);
    },
  });

  const back = <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>;
  if (project.isPending || claims.isPending) return <Skeleton shape="card" />;
  if (project.isError || claims.isError)
    return (
      <>
        {back}
        <LoadError
          error={project.error ?? claims.error}
          onRetry={() => void (project.error ? project.refetch() : claims.refetch())}
        />
      </>
    );
  const p = project.data;
  const takes = p.status === 'active' && p.expenseCategories !== null;
  // an empty draft left from an earlier start opens again instead of a second empty one
  const empty = claims.data.find((c) => c.status === 'draft' && c.items.length === 0);
  return (
    <div className="expenses-page">
      {back}
      {takes ? (
        <div className="expenses-stack">
          <Button
            variant="primary"
            fullWidth
            startIcon="add"
            disabled={!online}
            loading={start.isPending}
            onClick={() => (empty ? void open(empty.id) : start.mutate())}
          >
            {t('new')}
          </Button>
          {!online && <Text tone="muted">{t('form.offline')}</Text>}
          {start.error && (
            <Alert tone="error">
              {start.error instanceof ApiFailure ? start.error.message : te('text')}
            </Alert>
          )}
        </div>
      ) : (
        <Alert tone="info">{t('not_running')}</Alert>
      )}
      {claims.data.length === 0 ? (
        <EmptyState icon="folder" title={t('empty')} />
      ) : (
        claims.data.map((c) => <ClaimCard key={c.id} projectId={projectId} claim={c} />)
      )}
    </div>
  );
}

function ClaimCard({ projectId, claim: c }: { projectId: string; claim: Claim }) {
  const t = useTranslations('projects.expenses');
  const locale = useLocale() as Locale;
  return (
    <Card
      title={t('claim_title', { total: taka(c.total, locale) })}
      icon="money"
      action={<Chip tone={CLAIM_TONE[c.status]}>{t(`status.${c.status}`)}</Chip>}
    >
      <div className="expenses-stack">
        <Text tone="muted">
          {c.submittedAt
            ? t('sent_on', { date: formatDate(c.submittedAt) })
            : t('made_on', { date: formatDate(c.createdAt) })}
          {' · '}
          {t('items_count', { n: c.items.length, count: formatCount(c.items.length, locale) })}
        </Text>
        {c.status === 'returned' && c.returnedReason && <Text>{c.returnedReason}</Text>}
        <LinkButton variant="secondary" to={`/my-projects/${projectId}/expenses/${c.id}`}>
          {t('open')}
        </LinkButton>
      </div>
    </Card>
  );
}
