import { useCallback, useSyncExternalStore } from 'react';

/** Whether a media query holds now, read again when the screen or the query changes. */
export function useMedia(media: string): boolean {
  const subscribe = useCallback(
    (heard: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const query = window.matchMedia(media);
      query.addEventListener('change', heard);
      return () => query.removeEventListener('change', heard);
    },
    [media],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(media).matches === true);
}
