import { Alert, Button, ConfirmDialog, FieldHeader, Skeleton, Stack } from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { LoadError } from '../../components/LoadError';
import { useOnline } from '../../components/shell/use-online';
import type { QueuedIssue } from '../../offline/issues-store';
import type { TakenPhoto } from '../../offline/photo-queue';
import { loadStore, photoMessage, storeMessage } from '../applications/use-local-records';
import { PhotoCamera } from '../photos/PhotoCamera';
import { ISSUES_KEY } from './issues-api';
import { QueuedIssueCard } from './QueuedIssueCard';
import { RaiseIssueForm } from './RaiseIssueForm';
import { SentIssues } from './SentIssues';
import {
  loadIssuesStore,
  type PhoneIssues,
  phoneIssuesKey,
  usePhoneIssues,
} from './use-phone-issues';

/**
 * The problems of a project for the people who work on its site: a new one is told here, also
 * without network, and the ones the server lets them see are read online, each with its solution,
 * which they may open again when the problem is still there.
 */
export function ProjectIssuesPage() {
  const t = useTranslations('issues.phone');
  const { projectId = '' } = useParams();
  return (
    <AccountPage title={() => t('title')} wide ownHeader>
      {() => (
        <>
          <DocumentTitle title={t('title')} />
          <ProjectIssues key={projectId} projectId={projectId} />
        </>
      )}
    </AccountPage>
  );
}

function ProjectIssues({ projectId }: { projectId: string }) {
  const t = useTranslations('issues.phone');
  const tm = useTranslations('projects.mine');
  const phone = usePhoneIssues(projectId);
  return (
    <Stack gap={2}>
      <FieldHeader
        title={t('title')}
        back={{ label: tm('back'), to: `/my-projects/${projectId}` }}
      />
      {phone.isPending ? (
        <Skeleton shape="card" />
      ) : phone.error ? (
        <LoadError error={phone.error} onRetry={() => void phone.refetch()} />
      ) : (
        <Issues projectId={projectId} phone={phone.data} />
      )}
    </Stack>
  );
}

function Issues({ projectId, phone: { set, queued } }: { projectId: string; phone: PhoneIssues }) {
  const t = useTranslations('issues.phone');
  const to = useTranslations('issues.office');
  const td = useTranslations('distribution.today');
  const ta = useTranslations('applications.sync');
  const tq = useTranslations('sync');
  const tc = useTranslations('common.state.error');
  const online = useOnline();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [dropping, setDropping] = useState<QueuedIssue | null>(null);
  const [pending, setPending] = useState(false);
  // one the server has with its photos is in its own list
  const kept = queued.filter(
    (q) => q.state !== 'synced' || q.photosWaiting > 0 || q.photosRefused.length > 0,
  );
  useListAfterSending(kept);

  const change = (patch: Record<string, string | undefined>) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        for (const [key, value] of Object.entries(patch))
          if (value) next.set(key, value);
          else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const reread = () => queryClient.invalidateQueries({ queryKey: phoneIssuesKey(projectId) });
  const houseId = params.get('house');
  const closeForm = () => change({ raise: undefined, house: undefined });
  const retake = params.get('retake');
  // the photo may have been taken again since the link was drawn
  const retakable = queued.some((q) => q.photosRefused.some((p) => p.id === retake));

  const replace = async (photoId: string, prepare: () => Promise<TakenPhoto[]>) => {
    try {
      const store = await loadIssuesStore();
      const [photo] = await prepare();
      const done = photo !== undefined && (await store.retakeIssuePhoto(photoId, photo));
      setNotice(
        done
          ? { tone: 'success', text: td('retaken') }
          : { tone: 'error', text: td('retake_gone') },
      );
    } catch (error) {
      setNotice({ tone: 'error', text: photoMessage(error, tq) ?? td('photo_unreadable') });
    }
    await reread();
  };
  const drop = async (issue: QueuedIssue) => {
    setPending(true);
    try {
      await (await loadStore()).removeLocal(issue.clientUuid);
      setNotice({ tone: 'success', text: t('dropped') });
    } catch (error) {
      setNotice({ tone: 'error', text: storeMessage(error, ta) ?? tc('text') });
    } finally {
      setPending(false);
      setDropping(null);
      await reread();
    }
  };

  return (
    <>
      {notice ? (
        <Alert tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      {retake && !retakable ? (
        <Alert tone="error" onDismiss={() => change({ retake: undefined })}>
          {td('retake_gone')}
        </Alert>
      ) : null}
      {set && (params.has('raise') || houseId) ? (
        <RaiseIssueForm
          key={houseId}
          set={set}
          houseId={houseId}
          onSaved={() => {
            setNotice({ tone: 'success', text: td(online ? 'saved_online' : 'saved_offline') });
            closeForm();
            void reread();
          }}
          onCancel={closeForm}
        />
      ) : set ? (
        <div className="issue-raise">
          <Button
            variant="field"
            fullWidth
            startIcon="add"
            onClick={() => {
              setNotice(null);
              change({ raise: '1' });
            }}
          >
            {to('raise')}
          </Button>
        </div>
      ) : null}
      {kept.length > 0 ? (
        <Stack gap={1}>
          <h2 className="issue-part">{t('waiting')}</h2>
          {kept.map((q) => (
            <QueuedIssueCard key={q.clientUuid} issue={q} set={set} onDrop={() => setDropping(q)} />
          ))}
        </Stack>
      ) : null}
      {online ? (
        <SentIssues projectId={projectId} params={params} change={change} />
      ) : (
        <Alert tone="info">
          {set ? `${t('offline_list')} ${t('offline_raise')}` : t('offline_list')}
        </Alert>
      )}
      {retake && retakable && set ? (
        <PhotoCamera
          label={t('camera_title')}
          source={set.photoSource}
          onClose={() => change({ retake: undefined })}
          onTake={(prepare) => {
            change({ retake: undefined });
            void replace(retake, prepare);
          }}
        />
      ) : null}
      {dropping ? (
        <ConfirmDialog
          open
          title={t('drop_title')}
          message={t('drop_text')}
          tone="danger"
          confirmLabel={t('drop')}
          pending={pending}
          onConfirm={() => void drop(dropping)}
          onCancel={() => setDropping(null)}
        />
      ) : null}
    </>
  );
}

/** Reads the server's list again once a problem or a photo of one has left the phone. */
function useListAfterSending(kept: readonly QueuedIssue[]) {
  const queryClient = useQueryClient();
  const left = kept.reduce((n, q) => n + q.photosWaiting + (q.state === 'synced' ? 0 : 1), 0);
  const before = useRef(left);
  useEffect(() => {
    if (left < before.current) void queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
    before.current = left;
  }, [left, queryClient]);
}
