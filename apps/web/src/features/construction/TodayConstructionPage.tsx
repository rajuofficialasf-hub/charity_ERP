import { Alert, BulkList, CameraCapture, type CapturedPhoto, EmptyState, Skeleton } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useOnline } from '../../components/shell/use-online';
import type { HousePhoto } from '../../offline/construction-store';
import { photoMessage } from '../applications/use-local-records';
import { fromCamera, fromGallery } from '../distribution/row-photo';
import { houseNow } from './house-now';
import { HouseRow } from './HouseRow';
import { type HousesData, housesKey, loadConstructionStore, useHouses } from './use-houses';
import './construction.css';

/**
 * Today's construction on the paid volunteer's phone: the houses they look after as the phone
 * holds them from the last sync, each with the stage it stands at. An update is kept in the
 * phone's outbox with its photos, so the work goes on without network and reaches the office
 * when the network returns.
 */
export function TodayConstructionPage() {
  const t = useTranslations('construction.today');
  return (
    <AccountPage title={() => t('title')}>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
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
  return (
    <div className="construction-page">
      <Link to={`/my-projects/${projectId}`}>{tm('back')}</Link>
      {data.isPending ? (
        <Skeleton shape="card" />
      ) : data.error ? (
        <LoadError error={data.error} onRetry={() => void data.refetch()} />
      ) : data.data.set?.houses.length ? (
        <Houses projectId={projectId} set={data.data.set} queued={data.data.queued} />
      ) : (
        <EmptyState icon="home" title={t('empty')} description={t('empty_text')} />
      )}
    </div>
  );
}

function Houses({
  projectId,
  set,
  queued,
}: {
  projectId: string;
  set: NonNullable<HousesData['set']>;
  queued: HousesData['queued'];
}) {
  const t = useTranslations('construction');
  const td = useTranslations('distribution.today');
  const tq = useTranslations('sync');
  const online = useOnline();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [retaking, setRetaking] = useState<{ photoId: string; name: string } | null>(null);
  const [params, setParams] = useSearchParams();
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

  const replace = async (photoId: string, prepare: () => Promise<HousePhoto>) => {
    setRetaking(null);
    try {
      const store = await loadConstructionStore();
      const kept = await store.retakeHousePhoto(photoId, await prepare());
      setNotice(
        kept
          ? { tone: 'success', text: td('retaken') }
          : { tone: 'error', text: td('retake_gone') },
      );
    } catch (error) {
      setNotice({ tone: 'error', text: photoMessage(error, tq) ?? t('today.photo_unreadable') });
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
      {notice ? (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      <BulkList label={t('today.list')}>
        {set.houses.map((house) => (
          <HouseRow
            key={house.applicationId}
            projectId={projectId}
            set={set}
            house={houseNow(house, queued)}
            onChanged={(what) => {
              // eslint-disable-next-line security/detect-object-injection -- one of three fixed words
              setNotice({ tone: 'success', text: saved[what] });
              void reread();
            }}
          />
        ))}
      </BulkList>
      {retaking ? (
        <CameraCapture
          open
          label={t('today.camera_title', { name: retaking.name })}
          source={set.photoSource === 'camera_only' ? 'camera' : 'camera_or_gallery'}
          onClose={() => setRetaking(null)}
          onCapture={(photo: CapturedPhoto) =>
            void replace(retaking.photoId, () => fromCamera(photo))
          }
          {...(set.photoSource === 'camera_or_gallery'
            ? {
                onGallery: ([file]: File[]) => {
                  if (file) void replace(retaking.photoId, () => fromGallery(file));
                },
              }
            : {})}
        />
      ) : null}
    </>
  );
}
