import { z } from 'zod';

/** An issue type as a person chooses and reads it. */
export interface IssueType {
  code: string;
  label: { bn: string; en: string };
}

const ownTypes = z.object({
  issue_types: z.array(
    z.object({
      code: z.string(),
      label: z.object({ bn: z.string(), en: z.string() }),
      active: z.boolean().optional(),
    }),
  ),
});

const typesOf = (settings: unknown) => {
  const parsed = ownTypes.safeParse(settings);
  return parsed.success ? parsed.data.issue_types : [];
};

/**
 * The types an issue of a project may carry: the ones its issue log lists, or the admin's list
 * when the project has none of its own left in use.
 */
export function projectIssueTypes(settings: unknown, defaults: readonly IssueType[]): IssueType[] {
  const own = typesOf(settings)
    .filter((t) => t.active !== false)
    .map(({ code, label }) => ({ code, label }));
  return own.length ? own : [...defaults];
}

/**
 * The name of the type an issue was raised with, also once the project or the admin took the type
 * out of use; a code no list holds any more names itself.
 */
export function issueTypeOf(
  code: string,
  settings: unknown,
  defaults: readonly IssueType[],
): IssueType {
  const known =
    typesOf(settings).find((t) => t.code === code) ?? defaults.find((t) => t.code === code);
  return { code, label: known?.label ?? { bn: code, en: code } };
}
