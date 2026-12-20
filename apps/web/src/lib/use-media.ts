import { useEffect, useState } from 'react';

/** Whether a media query holds now, read again when the screen changes. */
export function useMedia(media: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(media).matches === true);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(media);
    const update = () => setMatches(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [media]);
  return matches;
}
