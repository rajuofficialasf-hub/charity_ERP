import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { DistributionSet } from '../../api/schemas';
import type { QueuedRow } from '../../offline/distribution-store';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

/** The phone's distribution store, loaded only by the screens that need it. */
export const loadDistributionStore = () => import('../../offline/distribution-store');

/** What today's distribution of a project reads from the phone. */
export interface TodayData {
  /** The project's data set of the last pull, or null when the phone holds none. */
  set: DistributionSet | null;
  /** The rows the phone holds for the project, newest first. */
  rows: QueuedRow[];
  /** Whether this phone took the project's group photo on this day. */
  groupTaken: boolean;
}

export const todayKey = (projectId: string, on: string) => ['distribution', 'today', projectId, on];

/**
 * The project's data set and rows as this phone holds them, read again whenever the sync engine
 * moves (a row sent, a pull taken). Nothing here asks the network.
 */
export function useToday(projectId: string, on: string) {
  const key = todayKey(projectId, on);
  useEngineRefresh(key);
  return useQuery({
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

/**
 * What the project's distribution counts, as the phone holds it: saplings on tree planting,
 * packages elsewhere (and on a project the phone holds no data set of).
 */
export function useStockUnit(): 'sapling' | 'package' {
  const { projectId = '' } = useParams();
  return useDistributionSet(projectId || null).data?.countsUnits ? 'sapling' : 'package';
}
