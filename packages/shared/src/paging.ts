import { z } from 'zod';

/**
 * The page fields of a list read by page number: the page from 1 up to the list's last page, and
 * a page size from 1 up to the list's largest, with its own default. Both come from the query
 * string, so they are read from text.
 */
export function pageQueryFields(sizes: { limit: number; maxLimit: number; maxPage: number }) {
  return {
    page: z.coerce.number().int().min(1).max(sizes.maxPage).default(1),
    limit: z.coerce.number().int().min(1).max(sizes.maxLimit).default(sizes.limit),
  };
}
