import { type ClaimDecision, CLAIM_DECISIONS, decidedState } from '@css/shared/expenses';
import { formatDate } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, Chip, DescriptionList, Page, Skeleton, Stack, Text } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../components/DocumentTitle';
import { OpenablePhoto } from '../../features/photos/OpenablePhoto';
import { LoadError } from '../../components/LoadError';
import { taka } from '../../features/expenses/amounts';
import {
  CLAIM_TONE,
  useCategoryName,
  useReferenceName,
} from '../../features/expenses/expenses-api';
import { useAuth } from '../../lib/auth';
import { ForbiddenContent } from '../AdminLayout';
import { accountKey, claimsKey, ledgerKey } from '../projects/accounts/accounts-api';
import { projectWithEtag, PROJECTS_KEY } from '../projects/projects-api';
import { canSeeAccounts, canWorkClaims } from '../roles';
import { DecisionDialog } from './DecisionDialog';
import {
  officeClaim,
  officeClaimKey,
  type OfficeClaimDetail,
  PAYMENT_METHOD_LIST,
  payClaim,
} from './office-claims-api';
import { PaymentDialog } from './PaymentDialog';
import './claim-review.css';

type Opened = { kind: 'decision'; decision: ClaimDecision } | { kind: 'payment' } | null;

/**
 * One volunteer's expense claim as the office reads it: the claimant with the mobile and the bank
 * details to pay, each item with its voucher photo, the decision and the payment. An official who
 * decides claims verifies it (allowing less on an item with a reason), sends it back or rejects
 * it, and records the payment of a verified claim once; a claim sent back is only rejected, and
 * only while its project is closing. The Finance Team reads it. The server decides each by area.
 */
export function ClaimReviewPage() {
  const { me } = useAuth();
  const { claimId = '' } = useParams();
  const allowed = Boolean(me && canSeeAccounts(me));
  const one = useQuery({
    queryKey: officeClaimKey(claimId),
    queryFn: () => officeClaim(claimId),
    enabled: allowed,
  });
  if (!me) return null;
  if (!allowed) return <ForbiddenContent />;
  if (one.isPending) return <Skeleton shape="card" />;
  if (one.isError)
    return (
      <Stack gap={2}>
        <BackLink projectId={null} />
        <LoadError error={one.error} onRetry={() => void one.refetch()} />
      </Stack>
    );
  return <ClaimReview claim={one.data} works={canWorkClaims(me)} />;
}

function BackLink({ projectId }: { projectId: string | null }) {
  const t = useTranslations('admin.money.claim');
  return (
    <Link to={projectId ? `/admin/projects/${projectId}/accounts` : '/admin/projects'}>
      {t('back')}
    </Link>
  );
}

function ClaimReview({ claim, works }: { claim: OfficeClaimDetail; works: boolean }) {
  const t = useTranslations('admin.money.claim');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState<Opened>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const project = useQuery({
    queryKey: [...PROJECTS_KEY, 'one', claim.projectId],
    // the same read as the session's frame, so the two share one entry
    queryFn: () => projectWithEtag(claim.projectId),
    enabled: works,
  });
  const status = project.data?.data.status;
  const running = status === 'active' || status === 'closing';
  const decisions =
    works && running
      ? CLAIM_DECISIONS.filter((d) => decidedState(claim.status, d, status === 'closing') !== null)
      : [];
  const payable = works && claim.status === 'verified';

  const changed = async (text: string) => {
    setOpened(null);
    setStale(false);
    setNotice(text);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: officeClaimKey(claim.id) }),
      queryClient.invalidateQueries({ queryKey: claimsKey(claim.projectId) }),
      queryClient.invalidateQueries({ queryKey: accountKey(claim.projectId) }),
      queryClient.invalidateQueries({ queryKey: ledgerKey(claim.projectId) }),
    ]);
  };

  return (
    <Stack gap={3}>
      <DocumentTitle title={t('title', { name: claim.volunteerName })} />
      <BackLink projectId={claim.projectId} />
      {stale ? (
        <Alert tone="warning" onDismiss={() => setStale(false)}>
          {t('stale')}
        </Alert>
      ) : null}
      {notice ? (
        <Alert tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}
      <Page title={t('title', { name: claim.volunteerName })} documentTitle={false} />
      {claim.status === 'returned' && claim.returnedReason ? (
        <Alert tone="warning" title={t('returned_title')}>
          {claim.returnedReason}
        </Alert>
      ) : null}
      {claim.status === 'rejected' && claim.rejectedReason ? (
        <Alert tone="error" title={t('rejected_title')}>
          {claim.rejectedReason}
        </Alert>
      ) : null}
      {claim.status === 'returned' && decisions.length ? (
        <Alert tone="info">{t('closing_note')}</Alert>
      ) : null}
      <Card
        title={t('card_title', { total: taka(claim.total, locale) })}
        headingLevel={2}
        action={
          decisions.length || payable ? (
            <Stack direction="row" gap={2} wrap>
              {decisions.map((decision) => (
                <Button
                  key={decision}
                  size="small"
                  variant={
                    decision === 'verify'
                      ? 'primary'
                      : decision === 'reject'
                        ? 'danger'
                        : 'secondary'
                  }
                  onClick={() => setOpened({ kind: 'decision', decision })}
                >
                  {t(`action.${decision}`)}
                </Button>
              ))}
              {payable ? (
                <Button
                  size="small"
                  variant="primary"
                  onClick={() => setOpened({ kind: 'payment' })}
                >
                  {t('action.pay')}
                </Button>
              ) : null}
            </Stack>
          ) : undefined
        }
      >
        <ClaimFacts claim={claim} />
      </Card>
      <Card title={t('items')} headingLevel={2}>
        <ClaimItems claim={claim} />
      </Card>
      {claim.payment ? <PaymentCard payment={claim.payment} /> : null}
      {opened?.kind === 'decision' ? (
        <DecisionDialog
          claim={claim}
          decision={opened.decision}
          onClose={() => setOpened(null)}
          onDone={(decision) => void changed(t(`done.${decision}`))}
          onStale={() => {
            setOpened(null);
            setNotice(null);
            setStale(true);
            void queryClient.invalidateQueries({ queryKey: officeClaimKey(claim.id) });
          }}
        />
      ) : null}
      {opened?.kind === 'payment' ? (
        <PaymentDialog
          amount={claim.verifiedTotal ?? ''}
          amountHint={t('payment.amount_hint')}
          pay={(key, body) => payClaim(claim.id, key, body)}
          onClose={() => setOpened(null)}
          onDone={() => void changed(t('done.pay'))}
        />
      ) : null}
    </Stack>
  );
}

/** Who claimed, how to reach and pay them, the state, the totals and the decision. */
function ClaimFacts({ claim }: { claim: OfficeClaimDetail }) {
  const t = useTranslations('admin.money.claim');
  const tm = useTranslations('admin.money');
  const locale = useLocale() as Locale;
  const bank = claim.claimant.bank;
  return (
    <DescriptionList
      items={[
        { label: t('claimant'), value: claim.volunteerName },
        ...(claim.claimant.mobile ? [{ label: t('mobile'), value: claim.claimant.mobile }] : []),
        {
          label: tm('account.claims.status'),
          value: <Chip tone={CLAIM_TONE[claim.status]}>{tm(`claim_status.${claim.status}`)}</Chip>,
        },
        { label: t('total'), value: taka(claim.total, locale) },
        ...(claim.verifiedTotal === null
          ? []
          : [{ label: t('verified_total'), value: taka(claim.verifiedTotal, locale) }]),
        ...(claim.submittedAt ? [{ label: t('sent'), value: formatDate(claim.submittedAt) }] : []),
        ...(claim.decidedByName && claim.decidedAt
          ? [
              {
                label: t('decided'),
                value: t('decided_value', {
                  name: claim.decidedByName,
                  date: formatDate(claim.decidedAt),
                }),
              },
            ]
          : []),
        // the bank details go only to a reader allowed them; absent, nothing is said
        ...(bank === undefined
          ? []
          : [
              {
                label: t('bank'),
                value: bank
                  ? [
                      bank.bankName,
                      bank.branchName,
                      bank.accountName,
                      bank.accountNumber,
                      bank.routingNumber,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : t('no_bank'),
              },
            ]),
      ]}
    />
  );
}

/** The items as claimed and as allowed, each with its voucher photo or the reason it has none. */
function ClaimItems({ claim }: { claim: OfficeClaimDetail }) {
  const t = useTranslations('admin.money.claim');
  const locale = useLocale() as Locale;
  const name = useCategoryName();
  return (
    <ul className="claim-review-items" aria-label={t('items')}>
      {claim.items.map((item) => (
        <li key={item.id} className="claim-review-item">
          <div className="claim-review-item-head">
            <strong>{name(item.categoryCode)}</strong>
            <span>{taka(item.amount, locale)}</span>
          </div>
          {item.verifiedAmount !== null && item.verifiedAmount !== item.amount ? (
            <Text tone="muted">
              {t('item_verified', { amount: taka(item.verifiedAmount, locale) })}
              {item.verifiedReason ? ` · ${item.verifiedReason}` : ''}
            </Text>
          ) : null}
          {item.description ? <Text>{item.description}</Text> : null}
          {item.voucherFileId ? (
            <div className="claim-review-voucher">
              <OpenablePhoto
                photos={[
                  {
                    fileId: item.voucherFileId,
                    alt: `${t('voucher')}: ${name(item.categoryCode)}`,
                  },
                ]}
                index={0}
              />
            </div>
          ) : (
            <Text tone="muted">{t('no_voucher')}</Text>
          )}
        </li>
      ))}
    </ul>
  );
}

/** How a paid claim was paid. */
function PaymentCard({ payment }: { payment: NonNullable<OfficeClaimDetail['payment']> }) {
  const t = useTranslations('admin.money.claim.payment');
  const locale = useLocale() as Locale;
  const method = useReferenceName(PAYMENT_METHOD_LIST);
  return (
    <Card title={t('card')} headingLevel={2}>
      <DescriptionList
        items={[
          { label: t('amount'), value: taka(payment.amount, locale) },
          { label: t('paid_on'), value: formatDate(payment.paidOn) },
          { label: t('method'), value: method(payment.methodCode) },
          ...(payment.transactionId
            ? [{ label: t('transaction'), value: payment.transactionId }]
            : []),
          { label: t('recorded_by'), value: payment.recordedByName },
        ]}
      />
    </Card>
  );
}
