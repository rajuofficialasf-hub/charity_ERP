import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../../api/client';
import type { ApplicationEvidence, ApplicationSummary } from '../../api/schemas';
import type { QueuedEvidence } from '../../offline/evidence-store';

export type { ApplicationEvidence };

/** The phone's evidence store and the engine, loaded only by the screens that need them. */
export const loadEvidenceStore = () => import('../../offline/evidence-store');
const loadEngine = () => import('../../offline/sync-engine');

export const evidenceKey = (applicationId: string) => ['applications', applicationId, 'evidence'];

/** The purchase evidence of an application as the server holds it. */
export const readEvidence = (applicationId: string) =>
  api<ApplicationEvidence>(`/applications/${applicationId}/evidence`);

/** What the store holds, or `none` when it is not open for this session (an official's). */
async function orNothing<T>(read: () => Promise<T>, none: T): Promise<T> {
  try {
    return await read();
  } catch {
    return none;
  }
}

/** Reads the phone again whenever the sync engine moves (a record sent, a pull taken). */
function useEngineRefresh(key: readonly unknown[]) {
  const queryClient = useQueryClient();
  const id = JSON.stringify(key);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    void loadEngine().then(({ syncEngine }) => {
      if (!alive) return;
      stop = syncEngine.subscribe(() => void queryClient.invalidateQueries({ queryKey: key }));
    });
    return () => {
      alive = false;
      stop?.();
    };
    // the key is the same while its text is
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, queryClient]);
}

/** Reads the server's evidence again after each finished sync, which may have sent a part of it. */
export function useEvidenceAfterSync(applicationId: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    void loadEngine().then(({ syncEngine }) => {
      if (!alive) return;
      let seen = syncEngine.status.lastSyncAt;
      stop = syncEngine.subscribe(({ lastSyncAt }) => {
        if (lastSyncAt === seen) return;
        seen = lastSyncAt;
        void queryClient.invalidateQueries({ queryKey: evidenceKey(applicationId) });
      });
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [applicationId, queryClient]);
}

export const paidKey = (projectId: string) => ['evidence', 'paid', projectId];

/** The paid applications of a project as this phone holds them. Nothing here asks the network. */
export function usePaidApplications(projectId: string) {
  const key = paidKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<ApplicationSummary[]> => {
      const store = await loadEvidenceStore();
      return orNothing(() => store.paidApplications(projectId), []);
    },
  });
}

/**
 * Asks the server for the phone's data set again when the phone does not hold the family yet (its
 * support was paid since the last pull); true while the answer is on its way.
 */
export function useMissingFamily(projectId: string, applicationId: string, missing: boolean) {
  const queryClient = useQueryClient();
  const pull = useQuery({
    queryKey: ['evidence', 'pull', projectId, applicationId],
    queryFn: async () => {
      const { syncEngine } = await loadEngine();
      await syncEngine.flush('open', { snapshot: true });
      await queryClient.invalidateQueries({ queryKey: paidKey(projectId) });
      return true;
    },
    enabled: missing,
    retry: false,
    gcTime: 0,
  });
  return missing && pull.isLoading;
}

export const queuedKey = (applicationId: string) => ['evidence', 'queued', applicationId];

/** The placard and vouchers of an application the phone still holds, oldest first. */
export function useQueuedEvidence(applicationId: string) {
  const key = queuedKey(applicationId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<QueuedEvidence[]> => {
      const store = await loadEvidenceStore();
      return orNothing(() => store.queuedEvidence(applicationId), []);
    },
  });
}
