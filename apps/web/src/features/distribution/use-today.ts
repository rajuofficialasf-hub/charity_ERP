import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { DistributionSet } from '../../api/schemas';
import type { QueuedRow } from '../../offline/distribution-store';

/** The phone's distribution store and the engine, loaded only by the screens that need them. */
export const loadDistributionStore = () => import('../../offline/distribution-store');
const loadEngine = () => import('../../offline/sync-engine');

/** What today's distribution of a project reads from the phone. */
export interface TodayData {
  /** The project's data set of the last pull, or null when the phone holds none. */
  set: DistributionSet | null;
  /** The rows the phone holds for the project, newest first. */
  rows: QueuedRow[];
  /** Whether this phone took the project's group photo on this day. */
  groupTaken: boolean;
}

/** What the store holds, or `none` when it is not open for this session (an official's). */
async function orNothing<T>(read: () => Promise<T>, none: T): Promise<T> {
  try {
    return await read();
  } catch {
    return none;
  }
}

export const todayKey = (projectId: string, on: string) => ['distribution', 'today', projectId, on];

/**
 * The project's data set and rows as this phone holds them, read again whenever the sync engine
 * moves (a row sent, a pull taken). Nothing here asks the network.
 */
export function useToday(projectId: string, on: string) {
  const queryClient = useQueryClient();
  const key = todayKey(projectId, on);
  const query = useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<TodayData> => {
      const store = await loadDistributionStore();
      const [set, rows, groupTaken] = await Promise.all([
        orNothing(() => store.cachedDistributionOf(projectId), null),
        orNothing(() => store.queuedRows(projectId), []),
        orNothing(() => store.groupPhotoTakenOn(projectId, on), false),
      ]);
      return { set, rows, groupTaken };
    },
  });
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
    // the key is made of these two
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, on, queryClient]);
  return query;
}

/** The project's data set alone, for the links and the home: null when the phone holds none. */
export function useDistributionSet(projectId: string | null) {
  return useQuery({
    queryKey: ['distribution', 'set', projectId],
    networkMode: 'always',
    enabled: projectId !== null,
    queryFn: async () => {
      const store = await loadDistributionStore();
      return orNothing(() => store.cachedDistributionOf(projectId!), null);
    },
  });
}

/** Every distribution project the phone holds, for the home. */
export function useDistributionSets() {
  return useQuery({
    queryKey: ['distribution', 'sets'],
    networkMode: 'always',
    queryFn: async () => {
      const store = await loadDistributionStore();
      return orNothing(() => store.cachedDistribution(), []);
    },
  });
}
