import { useSearchParams } from 'react-router';

/**
 * The part of a profile kept in the address as `?tab=`: the part the address asks for, and the
 * step to another one. The first part needs no name in the address, and a step replaces the entry,
 * so the back button leaves the profile and does not walk its parts.
 */
export function useProfileTab(first: string) {
  const [params, setParams] = useSearchParams();
  const open = (tab: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (tab === first) next.delete('tab');
        else next.set('tab', tab);
        return next;
      },
      { replace: true },
    );
  return [params.get('tab'), open] as const;
}
