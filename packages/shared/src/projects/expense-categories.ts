import { z } from 'zod';

const tickedSchema = z.object({ categories: z.array(z.string()) });

/**
 * The expense categories a project's volunteers may claim, as codes in the order of the admin's
 * list: the codes the project ticked in the settings of its volunteer expenses component, of those
 * the admin's list still holds active. A project that ticked nothing, or whose settings say
 * nothing readable, offers every active category, so a new project starts with all of them. A
 * category the admin switches off later stays on the claims made before and is no longer offered.
 * The API and the screens read the categories through this function and never from the raw key.
 */
export function projectExpenseCategories(settings: unknown, active: readonly string[]): string[] {
  const parsed = tickedSchema.safeParse(settings);
  if (!parsed.success || parsed.data.categories.length === 0) return [...active];
  const ticked = new Set(parsed.data.categories);
  const offered = active.filter((code) => ticked.has(code));
  return offered.length ? offered : [...active];
}
