import { Skeleton } from '@/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { LoadError } from '../../components/LoadError';

/**
 * The loading, error and empty states every data widget of the home shares. Nothing to show is one
 * quiet line: the home is where the work is, and an empty card must not push it down a phone.
 */
export function Loaded<T>({
  query,
  empty,
  isEmpty,
  children,
}: {
  query: UseQueryResult<T>;
  empty: string;
  isEmpty: (data: T) => boolean;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <Skeleton shape="card" />;
  if (query.error) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  if (!isEmpty(query.data)) return children(query.data);
  // a widget that is never empty passes no words
  return empty ? <p className="my-work-clear">{empty}</p> : null;
}
