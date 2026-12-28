import { useQuery } from '@tanstack/react-query';
import type { AnimalOnPhone, AnimalSet } from '../../api/schemas/sync';
import type { AnimalSlot } from '../../offline/animals-store';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

/** The phone's animals store, loaded only by the screens that need it. */
export const loadAnimalsStore = () => import('../../offline/animals-store');

export const animalSetKey = (projectId: string) => ['animals', 'set', projectId];
export const animalSlotsKey = (projectId: string) => ['animals', 'slots', projectId];

/** The animals of a session as this phone holds them, or null. Nothing here asks the network. */
export function useAnimalSet(projectId: string) {
  const key = animalSetKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<AnimalSet | null> => {
      const store = await loadAnimalsStore();
      return orNothing(() => store.animalSetOf(projectId), null);
    },
  });
}

/** Where each photo of the animals stands, the phone's queue read with the last pull. */
export function useAnimalSlots(projectId: string, animals: readonly AnimalOnPhone[] | undefined) {
  // the server's photos in the key: a pull that changes them reads the slots again
  const key = [
    ...animalSlotsKey(projectId),
    animals?.map((a) => `${a.animalId}:${a.photos.join('.')}`).join(',') ?? '',
  ];
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    enabled: animals !== undefined,
    queryFn: async (): Promise<Map<string, AnimalSlot[]>> => {
      const store = await loadAnimalsStore();
      return orNothing(() => store.slotsOf(animals ?? []), new Map());
    },
  });
}
