import { formatCount, isoDateInDhaka } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, BulkList, EmptyState, FieldHeader, Skeleton } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useOnline } from '../../components/shell/use-online';
import type { TakenPhoto } from '../../offline/photo-queue';
import { workOf } from '../../lib/work-kind';
import { photoMessage } from '../applications/use-local-records';
import { useIssueSets } from '../issues/use-phone-issues';
import { PhotoCamera } from '../photos/PhotoCamera';
import { houseNow } from './house-now';
import { HouseRow } from './HouseRow';
import { type HousesData, housesKey, loadConstructionStore, useHouses } from './use-houses';
import './construction.css';

/**
 * Today's work on the phone of the paid volunteer of houses, or of the volunteer who holds tube
 * wells: what they look after as the phone holds it from the last sync, each with the stage it
 * stands at (and a tube well with its money), under a head that shows how many of them have the
 * day's update. An update is kept in the phone's outbox with its photos, so the work goes on
 * without network and reaches the office when the network returns.
 */
export function TodayConstructionPage() {
  const t = useTranslations('construction.today');
  const { projectId = '' } = useParams();
  const work = { work: workOf(useHouses(projectId).data?.set?.stagedWork).kind };
  return (
    <AccountPage title={() => t('title', work)} ownHeader>
      {() => (
        <>
          <DocumentTitle title={t('title', work)} />
          <TodayConstruction />
        </>
      )}
    </AccountPage>
  );
}

function TodayConstruction() {
  const { projectId = '' } = useParams();
  const tm = useTranslations('projects.mine');
  const t = useTranslations('construction.today');
  const data = useHouses(projectId);
  const back = { label: tm('back'), to: `/my-projects/${projectId}` };
  const set = data.data?.set;
  const work = { work: workOf(set?.stagedWork).kind };
  return (
    <div className="construction-page">
      {!data.isPending && !data.error && set?.houses.length ? (
        <Houses projectId={projectId} set={set} queued={data.data?.queued ?? []} back={back} />
      ) : (
        <>
          <FieldHeader title={t('title', work)} back={back} />
          {data.isPending ? (
            <Skeleton shape="card" />
          ) : data.error ? (
            <LoadError error={data.error} onRetry={() => void data.refetch()} />
          ) : (
            <EmptyState icon="home" title={t('empty', work)} description={t('empty_text', work)} />
          )}
        </>
      )}
    </div>
  );
}

function Houses({
  projectId,
  set,
  queued,
  back,
}: {
  projectId: string;
  set: NonNullable<HousesData['set']>;
  queued: HousesData['queued'];
  back: { label: string; to: string };
}) {
  const t = useTranslations('construction');
  const td = useTranslations('distribution.today');
  const tq = useTranslations('sync');
  const online = useOnline();
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const work = { work: workOf(set.stagedWork).kind };
  // each house with what this phone wrote since the last pull, and how many have the day's update
  const houses = set.houses.map((house) => houseNow(house, queued));
  const today = isoDateInDhaka(new Date());
  const written = houses.filter((house) => house.last?.on === today).length;
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [retaking, setRetaking] = useState<{ photoId: string; name: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const issueSets = useIssueSets();
  const issueSet = issueSets.data?.find((s) => s.projectId === projectId);
  const tellable = new Set(issueSet?.houses.map((h) => h.applicationId));
  const retake = params.get('retake');
  const reread = () => queryClient.invalidateQueries({ queryKey: housesKey(projectId) });

  // the sync centre sends a refused photo here: the camera opens for its house, once
  useEffect(() => {
    if (!retake) return;
    let alive = true;
    void loadConstructionStore()
      .then((store) => store.retakeHouseOf(projectId, retake))
      .catch(() => null)
      .then((applicationId) => {
        if (!alive) return;
        setParams(
          (p) => {
            p.delete('retake');
            return p;
          },
          { replace: true },
        );
        if (!applicationId) {
          setNotice({ tone: 'error', text: td('retake_gone') });
          return;
        }
        const house = set.houses.find((h) => h.applicationId === applicationId);
        setRetaking({ photoId: retake, name: house?.beneficiaryName ?? t('office.unnamed') });
      });
    return () => {
      alive = false;
    };
    // the address names the photo once; the names around it do not start it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retake, projectId]);

  const replace = async (photoId: string, prepare: () => Promise<TakenPhoto[]>) => {
    setRetaking(null);
    try {
      const store = await loadConstructionStore();
      const [photo] = await prepare();
      const kept = photo !== undefined && (await store.retakeHousePhoto(photoId, photo));
      setNotice(
        kept
          ? { tone: 'success', text: td('retaken') }
          : { tone: 'error', text: td('retake_gone') },
      );
    } catch (error) {
      setNotice({ tone: 'error', text: photoMessage(error, tq) ?? td('photo_unreadable') });
    }
    await reread();
  };
  const saved = {
    saved: td(online ? 'saved_online' : 'saved_offline'),
    taken_back: t('progress.done.withdraw'),
    dropped: t('today.dropped'),
  };

  return (
    <>
      <FieldHeader
        title={t('today.title', work)}
        back={back}
        progress={{
          label: t('today.progress', {
            ...work,
            done: formatCount(written, locale),
            total: formatCount(houses.length, locale),
          }),
          value: written,
          max: houses.length,
        }}
      />
      {notice ? (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      <BulkList label={t('today.list', work)}>
        {houses.map((house) => (
          <HouseRow
            key={house.applicationId}
            projectId={projectId}
            set={set}
            house={house}
            mayTellProblem={tellable.has(house.applicationId)}
            onChanged={(what) => {
              // eslint-disable-next-line security/detect-object-injection -- one of three fixed words
              setNotice({ tone: 'success', text: saved[what] });
              void reread();
            }}
          />
        ))}
      </BulkList>
      {retaking ? (
        <PhotoCamera
          label={t('today.camera_title', { name: retaking.name })}
          source={set.photoSource}
          onClose={() => setRetaking(null)}
          onTake={(prepare) => void replace(retaking.photoId, prepare)}
        />
      ) : null}
    </>
  );
}
