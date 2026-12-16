import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

const loadEngine = () => import('../../offline/sync-engine');

/** What the phone's store holds, or `none` when it is not open for this session (an official's). */
export async function orNothing<T>(read: () => Promise<T>, none: T): Promise<T> {
  try {
    return await read();
  } catch {
    return none;
  }
}

/** Reads the phone again whenever the sync engine moves (a record sent, a pull taken). */
export function useEngineRefresh(key: readonly unknown[]) {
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
