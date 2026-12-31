import { type Bilingual, type Locale, localized } from '@css/shared/i18n';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'use-intl';
import { api } from '../../api/client';
import type { Workflow } from '../../api/schemas';

export type { Workflow };

export const WORKFLOWS_KEY = ['admin', 'workflows'] as const;

/** GET /workflows: every template a project may be made from, a template added since included. */
export const workflows = () => api<Workflow[]>('/workflows');

/**
 * The workflows, for the screens that make and set up a project (their callers hold the setup
 * permission the list asks for). The list changes only with a release, so it is kept a while.
 */
export const useWorkflows = (enabled = true) =>
  useQuery({ queryKey: WORKFLOWS_KEY, queryFn: workflows, enabled, staleTime: 5 * 60_000 });

/**
 * Whether a project of the workflow asks for a per-volunteer limit: as its template says, and asked
 * while the list is not read yet or names no such workflow, so nothing is left out unseen.
 */
export const limitRequiredOf = (list: readonly Workflow[] | undefined, key: string) =>
  list?.find((w) => w.key === key)?.limitRequired ?? true;

/**
 * A workflow's name: the app's own text of a shipped workflow in the chosen list of names (short,
 * or the longer one of a choice), else the name its template carries, else the key itself.
 */
export function useWorkflowName(names: 'workflow' | 'workflow_option' = 'workflow') {
  const t = useTranslations(`admin.projects.${names}`);
  const locale = useLocale() as Locale;
  return (key: string, title?: Bilingual | undefined) =>
    t.has(key as never) ? t(key as never) : title ? localized(title, locale) : key;
}
