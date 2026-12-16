import { useQuery } from '@tanstack/react-query';
import type { IssueSet } from '../../api/schemas/sync';
import type { QueuedIssue } from '../../offline/issues-store';
import { orNothing, useEngineRefresh } from '../sync/phone-read';

/** The phone's store of the problems told, loaded only by the screens that need it. */
export const loadIssuesStore = () => import('../../offline/issues-store');

export interface PhoneIssues {
  /** What telling a problem needs, or null where the person may tell none. */
  set: IssueSet | null;
  /** The problems the phone still holds for the project, newest first. */
  queued: QueuedIssue[];
}

export const phoneIssuesKey = (projectId: string) => ['phone-issues', projectId];

/**
 * What a project's problems need and hold on this phone, read again whenever the sync engine
 * moves. Nothing here asks the network.
 */
export function usePhoneIssues(projectId: string) {
  const key = phoneIssuesKey(projectId);
  useEngineRefresh(key);
  return useQuery({
    queryKey: key,
    networkMode: 'always',
    queryFn: async (): Promise<PhoneIssues> => {
      const store = await loadIssuesStore();
      const [set, queued] = await Promise.all([
        orNothing(() => store.cachedIssueSetOf(projectId), null),
        orNothing(() => store.queuedIssues(projectId), []),
      ]);
      return { set, queued };
    },
  });
}

const SETS_KEY = ['phone-issues', 'sets'];

/** Every project the person may tell a problem of, for the links. */
export function useIssueSets() {
  useEngineRefresh(SETS_KEY);
  return useQuery({
    queryKey: SETS_KEY,
    networkMode: 'always',
    queryFn: async () => {
      const { cachedIssueSets } = await import('../../offline/snapshot');
      return orNothing(() => cachedIssueSets(), []);
    },
  });
}
