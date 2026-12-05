import { claimEditable } from '@css/shared/expenses';
import { formatDate, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Card, Chip, DescriptionList, Skeleton, Text } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { myProject, myProjectKey } from '../projects/my-projects-api';
import { ClaimForm } from './ClaimForm';
import {
  type Claim,
  CLAIM_TONE,
  ownClaim,
  ownClaimKey,
  ownClaimsKey,
  useCategoryName,
} from './expenses-api';
import './expenses.css';

/**
 * One of the volunteer's expense claims: its state, total and the office's decision, with the
 * reason of a send-back or a rejection. A draft, or a claim sent back while the project runs,
 * opens its items for editing and sending; any other claim shows them as they stand.
 */
export function ClaimDetailPage() {
  const t = useTranslations('projects.expenses');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <ClaimView />
        </>
      )}
    </AccountPage>
  );
}

function ClaimView() {
  const { projectId = '', claimId = '' } = useParams();
  const t = useTranslations('projects.expenses');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [sent, setSent] = useState(false);
  const project = useQuery({
    queryKey: myProjectKey(projectId),
    queryFn: () => myProject(projectId),
  });
  const one = useQuery({ queryKey: ownClaimKey(claimId), queryFn: () => ownClaim(claimId) });

  const back = <Link to={`/my-projects/${projectId}/expenses`}>{t('back')}</Link>;
  if (project.isPending || one.isPending) return <Skeleton shape="card" />;
  if (project.isError || one.isError)
    return (
      <>
        {back}
        <LoadError
          error={project.error ?? one.error}
          onRetry={() => void (project.error ? project.refetch() : one.refetch())}
        />
      </>
    );
  const p = project.data;
  const claim = one.data;
  const categories = p.expenseCategories;
  const editable = claimEditable(claim.status) && p.status === 'active' && categories !== null;
  const taka = (amount: string) => formatTaka(Number(amount), locale);

  const changed = (next: Claim) => {
    queryClient.setQueryData(ownClaimKey(next.id), next);
    void queryClient.invalidateQueries({ queryKey: ownClaimsKey(projectId) });
  };

  return (
    <div className="expenses-page">
      {back}
      {sent && claim.status === 'submitted' && (
        <Alert tone="success" onDismiss={() => setSent(false)}>
          {t('sent_note')}
        </Alert>
      )}
      {claim.status === 'returned' && claim.returnedReason && (
        <Alert tone="warning" title={t('returned_title')}>
          {claim.returnedReason}
        </Alert>
      )}
      {claim.status === 'rejected' && claim.rejectedReason && (
        <Alert tone="error" title={t('rejected_title')}>
          {claim.rejectedReason}
        </Alert>
      )}
      <Card
        title={t('claim_title', { total: taka(claim.total) })}
        icon="money"
        action={<Chip tone={CLAIM_TONE[claim.status]}>{t(`status.${claim.status}`)}</Chip>}
      >
        <DescriptionList
          items={[
            { label: t('total'), value: taka(claim.total) },
            ...(claim.verifiedTotal === null
              ? []
              : [{ label: t('verified_total'), value: taka(claim.verifiedTotal) }]),
            {
              label: claim.submittedAt ? t('sent_day') : t('made_day'),
              value: formatDate(claim.submittedAt ?? claim.createdAt),
            },
          ]}
        />
      </Card>
      {editable ? (
        <ClaimForm
          claim={claim}
          categories={categories}
          onChanged={changed}
          onSent={(next) => {
            changed(next);
            setSent(true);
          }}
        />
      ) : (
        <ClaimItems claim={claim} />
      )}
    </div>
  );
}

/** The items of a claim as they stand: the amount, the office's allowed amount and its reason. */
function ClaimItems({ claim }: { claim: Claim }) {
  const t = useTranslations('projects.expenses');
  const locale = useLocale() as Locale;
  const name = useCategoryName();
  const taka = (amount: string) => formatTaka(Number(amount), locale);
  return (
    <ul className="expenses-items" aria-label={t('form.label')}>
      {claim.items.map((item) => (
        <li key={item.id} className="expenses-item">
          <div className="expenses-item-head">
            <strong>{name(item.categoryCode)}</strong>
            <span>{taka(item.amount)}</span>
          </div>
          {item.verifiedAmount !== null && item.verifiedAmount !== item.amount && (
            <Text tone="muted">
              {t('item.verified', { amount: taka(item.verifiedAmount) })}
              {item.verifiedReason ? ` · ${item.verifiedReason}` : ''}
            </Text>
          )}
          {item.description && <Text>{item.description}</Text>}
          <Text tone="muted">{item.voucherFileId ? t('item.voucher') : t('item.no_voucher')}</Text>
        </li>
      ))}
    </ul>
  );
}
