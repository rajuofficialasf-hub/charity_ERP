import { useQuery } from '@tanstack/react-query';
import type { ConstructionSet } from '../../api/schemas/sync';
import type { QueuedUpdate } from '../../offline/construction-store';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

/** The phone's construction store, loaded only by the screens that need it. */
export const loadConstructionStore = () => import('../../offline/construction-store');

export interface HousesData {
  /** The project's houses of the last pull, or null when the phone holds none. */
  set: ConstructionSet | null;
  /** The updates the phone holds for the project, oldest first. */
  queued: QueuedUpdate[];
}

export const housesKey = (projectId: string) => ['construction', 'houses', projectId];

/**
 * A project's houses and the updates written of them as this phone holds them, read again whenever
 * the sync engine moves. Nothing here asks the network.
 */
export function useHouses(projectId: string) {
  const key = housesKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<HousesData> => {
      const store = await loadConstructionStore();
      const [set, queued] = await Promise.all([
        orNothing(() => store.cachedConstructionOf(projectId), null),
        orNothing(() => store.queuedUpdates(projectId), []),
      ]);
      return { set, queued };
    },
  });
}

const SETS_KEY = ['construction', 'sets'];

/** Every construction project whose houses the phone holds, for the home and the links. */
export function useConstructionSets() {
  useEngineRefresh(SETS_KEY);
  return useQuery({
    queryKey: SETS_KEY,
    networkMode: 'always',
    queryFn: async () => {
      const { cachedConstruction } = await import('../../offline/snapshot');
      return orNothing(() => cachedConstruction(), []);
    },
  });
}
