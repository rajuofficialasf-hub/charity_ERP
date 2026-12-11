import { formatDate, formatDateTime, formatTaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Button, Card, DescriptionList, Text } from '@/ui';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { OfficeApplication } from './applications-api';
import { ZakatDialog } from './ZakatDialog';

type Official = NonNullable<OfficeApplication['implementingOfficer']>;

/**
 * The zakat assessment on the review page, for the office: the three totals, the nisab they are
 * measured against with the date it took effect, and the system's proposal; once decided, the
 * approving আলেম's decision with who and when. The officer and the আলেম are named from the
 * assignments. Only the project's own Official দায়ী of the area decides, while a nisab is set.
 */
export function ZakatPanel({
  application: a,
  etag,
  onDecided,
}: {
  application: OfficeApplication;
  etag: string;
  onDecided: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.zakat');
  const locale = useLocale() as Locale;
  const [deciding, setDeciding] = useState(false);
  const zakat = a.zakat;
  if (!zakat) return null;
  const money = (value: string | null) =>
    value === null ? '—' : formatTaka(Number(value), locale);
  const person = (official: Official | null | undefined) =>
    official ? [official.name, official.mobile].filter(Boolean).join(' · ') : t('nobody');
  const decidable = zakat.mayDecide && zakat.nisab !== null;
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        decidable ? (
          <Button variant="secondary" size="small" onClick={() => setDeciding(true)}>
            {zakat.decision ? t('change') : t('decide')}
          </Button>
        ) : null
      }
    >
      {zakat.nisab ? null : <Alert tone="info">{t('nisab_missing')}</Alert>}
      <DescriptionList
        items={[
          { label: t('total_assets'), value: money(zakat.totalAssets) },
          { label: t('total_debts'), value: money(zakat.totalDebts) },
          { label: t('net_assets'), value: money(zakat.netAssets) },
          ...(zakat.nisab
            ? [
                {
                  label: t('nisab'),
                  value: t('nisab_value', {
                    amount: money(zakat.nisab.value),
                    date: formatDate(zakat.nisab.effectiveFrom),
                  }),
                },
              ]
            : []),
          {
            label: t('proposal'),
            value: zakat.proposal ? t(`choice.${zakat.proposal}`) : t('no_proposal'),
          },
          {
            label: t('decision'),
            value: zakat.decision ? (
              <>
                <Text>{t(`choice.${zakat.decision}`)}</Text>
                {zakat.decidedBy && zakat.decidedAt ? (
                  <Text tone="muted">
                    {t('decided_by', {
                      name: zakat.decidedBy.name,
                      time: formatDateTime(zakat.decidedAt, locale),
                    })}
                  </Text>
                ) : null}
              </>
            ) : (
              t('undecided')
            ),
          },
          ...(zakat.comment ? [{ label: t('comment'), value: zakat.comment }] : []),
          { label: t('implementing_officer'), value: person(a.implementingOfficer) },
          ...(a.approvingAlem
            ? [{ label: t('approving_alem'), value: person(a.approvingAlem) }]
            : []),
        ]}
      />
      <Text tone="muted">{t('proposal_help')}</Text>
      {deciding ? (
        <ZakatDialog
          applicationId={a.id}
          etag={etag}
          initial={{ decision: zakat.decision ?? zakat.proposal, comment: zakat.comment }}
          onClose={() => setDeciding(false)}
          onDone={() => {
            setDeciding(false);
            void onDecided();
          }}
        />
      ) : null}
    </Card>
  );
}
