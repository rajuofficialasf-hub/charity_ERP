import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../../api/client';
import type { ApplicationEvidence } from '../../api/schemas';
import { type WorkKind, workOf } from '../../lib/work-kind';
import type { EvidenceApplication, QueuedEvidence } from '../../offline/evidence-store';
import { useConstructionSets } from '../construction/use-houses';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

export type { ApplicationEvidence };

/** The phone's evidence store and the engine, loaded only by the screens that need them. */
export const loadEvidenceStore = () => import('../../offline/evidence-store');
const loadEngine = () => import('../../offline/sync-engine');

export const evidenceKey = (applicationId: string) => ['applications', applicationId, 'evidence'];

/** The purchase evidence of an application as the server holds it. */
export const readEvidence = (applicationId: string) =>
  api<ApplicationEvidence>(`/applications/${applicationId}/evidence`);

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

/**
 * Whose evidence a project takes, as the phone holds it: a tube well's vouchers on a safe water
 * project, a family's purchase otherwise. The texts of the evidence screens choose by it.
 */
export function useEvidenceWork(projectId: string): { work: WorkKind } {
  const sets = useConstructionSets();
  return { work: workOf(sets.data?.find((s) => s.projectId === projectId)?.stagedWork).kind };
}

/** The paid applications of a project as this phone holds them. Nothing here asks the network. */
export function usePaidApplications(projectId: string) {
  const key = paidKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<EvidenceApplication[]> => {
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
