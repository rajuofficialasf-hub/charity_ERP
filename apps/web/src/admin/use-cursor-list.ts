import { type QueryKey, useInfiniteQuery } from '@tanstack/react-query';

/** A page of a list read with its envelope: the rows and the cursor of the next page, if any. */
interface CursorPage<Row> {
  data: Row[];
  meta: { nextCursor?: string | null };
}

/**
 * A list read page by page through its cursor, newest first: the query, for its loading, error and
 * next page, and every row read so far.
 */
export function useCursorList<Row>(
  queryKey: QueryKey,
  read: (cursor: string | null) => Promise<CursorPage<Row>>,
) {
  const list = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.meta.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  return { list, rows };
}
