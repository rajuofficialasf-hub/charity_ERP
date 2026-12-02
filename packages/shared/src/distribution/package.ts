import type { z } from 'zod';
import { packageItemsSchema } from '../jsonb/component-settings.js';

/** One item of a distribution project's package, such as a blanket, or rice, lentils and oil. */
export type PackageItem = z.infer<typeof packageItemsSchema>[number];

/**
 * The items of a project's package, read from the stored settings of its dispatch component. A
 * project that lists none, or a value the schema does not take, has no items, so a partial
 * distribution cannot be recorded there; the API, the screens and the setup read the list
 * through this function only.
 */
export function packageItems(settings: unknown): PackageItem[] {
  const stored =
    typeof settings === 'object' && settings !== null && !Array.isArray(settings)
      ? (settings as { package_items?: unknown }).package_items
      : undefined;
  const parsed = packageItemsSchema.safeParse(stored);
  return parsed.success ? parsed.data : [];
}
