import type { StageStatus } from '@css/shared/construction';
import { formatCount, formatDate, isoDateInDhaka } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import type { OutboxState } from '@css/shared/sync';
import { Alert, BulkRow, Button, ConfirmDialog, LinkButton, type StatusKey, Text } from '@/ui';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import type { ConstructionSet } from '../../api/schemas/sync';
import { useOnline } from '../../components/shell/use-online';
import { failureReason } from '../sync/failure-reason';
import { workOf } from '../../lib/work-kind';
import { taka } from '../expenses/amounts';
import { type HouseNow, mayTakeBack } from './house-now';
import { HouseForm } from './HouseForm';
import { loadConstructionStore } from './use-houses';

const STAGE_LOOK: Record<StageStatus, StatusKey> = {
  pending: 'submitted',
  in_progress: 'implementation',
  blocked: 'rejected',
  completed: 'completed',
};
const SYNC_LOOK: Record<OutboxState, StatusKey> = {
  pending: 'sync_pending',
  syncing: 'sync_syncing',
  synced: 'sync_synced',
  failed: 'sync_failed',
};

/** The update a person is asked about before it goes: the last one, or a refused one. */
type Leaving = { clientUuid: string | null; serverId: string | null; refused: boolean };

/**
 * One house of the paid volunteer, or one tube well of the volunteer who holds it: the stage it
 * stands at, the last update with its way to the office, the day's new update, and the last one
 * taken back. A tube well also shows its advances and vouchers, and once the office completed it,
 * what is still to give back.
 */
export function HouseRow({
  projectId,
  set,
  house,
  mayTellProblem,
  onChanged,
}: {
  projectId: string;
  set: ConstructionSet;
  house: HouseNow;
  /** Whether the person may tell a problem of this house now. */
  mayTellProblem: boolean;
  /** Something was kept or taken back: the page says so and reads the phone again. */
  onChanged: (what: 'saved' | 'taken_back' | 'dropped') => void;
}) {
  const t = useTranslations('construction');
  const td = useTranslations('distribution.today');
  const ta = useTranslations('applications.sync');
  const ti = useTranslations('issues.office');
  const te = useTranslations('errors');
  const tr = useTranslations('sync.centre.refused');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const online = useOnline();
  const [writing, setWriting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const work = { work: workOf(set.stagedWork).kind };
  const money = house.money;
  const name = house.beneficiaryName ?? t('office.unnamed');
  const appNo = house.appNo ?? t('office.no_number');
  const labelOf = (key: string) => {
    const stage = set.stages.find((s) => s.key === key);
    return stage ? localized(stage.label, locale) : key;
  };
  const at = house.stages.findIndex((s) => s.key === house.currentStage);
  const current = house.stages.find((s) => s.key === house.currentStage);
  // a tube well the office closed as not installed is listed only for the money to give back
  const closed = house.status === 'closed';
  const { last, sent } = house;
  const takeable = last !== null && mayTakeBack(house, isoDateInDhaka(new Date()));
  const needsNetwork = takeable && last.serverId !== null && !online;

  const leave = async () => {
    if (!leaving) return;
    const { refused, ...update } = leaving;
    setPending(true);
    setError(null);
    try {
      const store = await loadConstructionStore();
      await store.takeBackUpdate(house.applicationId, update);
      onChanged(refused ? 'dropped' : 'taken_back');
    } catch (failure) {
      setError(
        failure instanceof ApiFailure
          ? failure.message
          : failure instanceof Error && failure.message === 'offline.record_on_its_way'
            ? ta('record_on_its_way')
            : tc('state.error.text'),
      );
    } finally {
      setPending(false);
      setLeaving(null);
    }
  };

  return (
    <>
      <BulkRow
        title={name}
        meta={house.village ? td('meta', { appNo, village: house.village }) : appNo}
        state={
          closed
            ? { status: 'closed', label: t('today.not_installed') }
            : current
              ? {
                  status: STAGE_LOOK[current.status],
                  label: t('today.stage', {
                    stage: labelOf(current.key),
                    status: t(`today.status.${current.status}`),
                  }),
                }
              : { status: 'completed', label: t('today.all_done') }
        }
        photoState={
          house.photosRefused.length
            ? {
                status: 'sync_failed',
                label: t('today.photos_refused', {
                  n: house.photosRefused.length,
                  count: formatCount(house.photosRefused.length, locale),
                }),
              }
            : house.photosWaiting
              ? {
                  status: 'photo_pending',
                  label: t('today.photos_waiting', {
                    n: house.photosWaiting,
                    count: formatCount(house.photosWaiting, locale),
                  }),
                }
              : undefined
        }
        syncState={
          house.refused.length
            ? { status: 'sync_failed', label: ta('failed') }
            : sent
              ? {
                  status: SYNC_LOOK[sent.state],
                  label: sent.state === 'synced' ? td('sent') : ta(sent.state),
                }
              : undefined
        }
        quickAction={
          house.mayRecord && !writing
            ? {
                label: t('progress.record'),
                icon: 'edit',
                onClick: () => {
                  setWriting(true);
                  setExpanded(true);
                  setError(null);
                },
              }
            : undefined
        }
        expanded={expanded}
        onExpandedChange={setExpanded}
      >
        <div className="construction-stack">
          <Text size="small" tone={current && !closed ? 'muted' : undefined}>
            {closed
              ? t('today.closed_not_installed')
              : current
                ? t('today.place', {
                    n: formatCount(at + 1, locale),
                    total: formatCount(house.stages.length, locale),
                  })
                : house.status === 'completed' && money
                  ? t('today.completed')
                  : t('today.all_done_text', work)}
          </Text>
          {money ? (
            <Text size="small">
              {t('today.money', {
                advances: taka(money.advances, locale),
                vouchers: taka(money.vouchers, locale),
              })}
            </Text>
          ) : null}
          {money && (closed || house.status === 'completed') && Number(money.outstanding) > 0 ? (
            <Text size="small">
              {t('today.to_return', { amount: taka(money.outstanding, locale) })}
            </Text>
          ) : null}
          {house.receiverName ? (
            <Text size="small">{t('today.receiver', { name: house.receiverName })}</Text>
          ) : null}
          {current && !closed && !house.mayRecord ? (
            <Text size="small">{t('today.not_yet', work)}</Text>
          ) : null}
          <Text size="small">
            {last
              ? t('today.last', {
                  date: formatDate(last.on),
                  stage: labelOf(last.stage),
                  outcome: t(`progress.outcome.${last.outcome}`),
                })
              : t('office.no_update')}
          </Text>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {mayTellProblem && !closed ? (
            <div>
              <LinkButton
                variant="text"
                startIcon="warning"
                to={`/my-projects/${projectId}/issues?house=${house.applicationId}`}
              >
                {ti('raise')}
              </LinkButton>
            </div>
          ) : null}
          {takeable && !writing ? (
            <div className="construction-line">
              <Button
                variant="secondary"
                size="small"
                disabled={needsNetwork}
                onClick={() =>
                  setLeaving({
                    clientUuid: last.clientUuid,
                    serverId: last.serverId,
                    refused: false,
                  })
                }
              >
                {t('progress.withdraw.action')}
              </Button>
              {needsNetwork ? (
                <Text size="small" tone="muted">
                  {t('today.take_back_online')}
                </Text>
              ) : null}
            </div>
          ) : null}
          {house.photosRefused.map((p) => (
            <div key={p.id} className="construction-refused">
              <Text size="small" tone="error">
                {t('today.photo_refused', {
                  reason: failureReason(te, p.failureCode, null, ta('failed')),
                })}
              </Text>
              <LinkButton variant="text" startIcon="camera" to={`?retake=${p.id}`}>
                {tr('retake')}
              </LinkButton>
            </div>
          ))}
          {house.refused.map((u) => (
            <div key={u.clientUuid} className="construction-refused">
              <Text size="small" tone="error">
                {t('today.refused', {
                  date: formatDate(u.on),
                  stage: labelOf(u.stage),
                  outcome: t(`progress.outcome.${u.outcome}`),
                  reason: failureReason(te, u.failureCode, u.failureParams, ta('failed')),
                })}
              </Text>
              <Button
                variant="text"
                size="small"
                onClick={() =>
                  setLeaving({ clientUuid: u.clientUuid, serverId: null, refused: true })
                }
              >
                {t('today.drop')}
              </Button>
            </div>
          ))}
          {writing ? (
            <HouseForm
              projectId={projectId}
              set={set}
              house={house}
              name={name}
              onSaved={() => {
                setWriting(false);
                onChanged('saved');
              }}
              onCancel={() => setWriting(false)}
            />
          ) : null}
        </div>
      </BulkRow>
      {leaving ? (
        <ConfirmDialog
          open
          title={leaving.refused ? t('today.drop_title') : t('progress.withdraw.title')}
          message={
            leaving.refused
              ? t('today.drop_text')
              : leaving.serverId
                ? t('progress.withdraw.message')
                : t('today.take_back_text')
          }
          confirmLabel={leaving.refused ? t('today.drop') : t('progress.withdraw.action')}
          onConfirm={() => void leave()}
          onCancel={() => setLeaving(null)}
          pending={pending}
        />
      ) : null}
    </>
  );
}
