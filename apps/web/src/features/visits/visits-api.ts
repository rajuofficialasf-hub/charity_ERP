import { useQuery } from '@tanstack/react-query';
import type { VisitSet } from '../../api/schemas/sync';
import type { QueuedVisit } from '../../offline/visits-store';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

/** The phone's visits store, loaded only by the screens that need it. */
export const loadVisitsStore = () => import('../../offline/visits-store');

export const visitSetKey = (projectId: string) => ['visits', 'set', projectId];
export const queuedVisitsKey = (applicationId: string) => ['visits', 'queued', applicationId];

/** The visits of a project as this phone holds them, or null. Nothing here asks the network. */
export function useVisitSet(projectId: string) {
  const key = visitSetKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<VisitSet | null> => {
      const store = await loadVisitsStore();
      return orNothing(() => store.visitSetOf(projectId), null);
    },
  });
}

export const projectVisitsKey = (projectId: string) => ['visits', 'queued-project', projectId];

/** The visits of a project the phone still holds, oldest first. */
export function useProjectQueuedVisits(projectId: string) {
  const key = projectVisitsKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<QueuedVisit[]> => {
      const store = await loadVisitsStore();
      return orNothing(() => store.queuedVisitsOf(projectId), []);
    },
  });
}

/** The visits of an application the phone still holds, oldest first. */
export function useQueuedVisits(applicationId: string) {
  const key = queuedVisitsKey(applicationId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<QueuedVisit[]> => {
      const store = await loadVisitsStore();
      return orNothing(() => store.queuedVisits(applicationId), []);
    },
  });
}
