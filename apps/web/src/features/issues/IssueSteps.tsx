import { Alert, ConfirmDialog } from '@/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { type Issue, ISSUES_KEY, type IssueStep, stepIssue } from './issues-api';

/** What a step did: it went through, or the issue had changed and was read again. */
export type IssueOutcome = 'raised' | 'assigned' | 'resolved' | 'reopened' | 'changed';

/** The answers that mean the issue is no longer as it was read: moved, or changed. */
const STALE = [409, 412];
const DONE = { assign: 'assigned', resolve: 'resolved', reopen: 'reopened' } as const;

/** Sends one step of an issue as it was read and refreshes every read of the issues. */
export function useStep(issue: Issue, onDone: (outcome: IssueOutcome) => void) {
  const t = useTranslations('issues');
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
  const save = useMutation({
    mutationFn: (step: IssueStep) => stepIssue(issue, step),
    onSuccess: async (_, { step }) => {
      await refresh();
      // eslint-disable-next-line security/detect-object-injection -- one of the three steps
      onDone(DONE[step]);
    },
    onError: async (error) => {
      if (!(error instanceof ApiFailure) || !STALE.includes(error.status)) return;
      await refresh();
      onDone('changed');
    },
  });
  // the server's refusal in its own words; anything else is a request that got no answer
  const failure = !save.isError
    ? null
    : save.error instanceof ApiFailure
      ? (save.error.details[0]?.message ?? save.error.message)
      : t('offline');
  return { save, failure };
}

/** Solves an issue with the solution in words, or opens it again with the reason. */
export function TextStepDialog({
  issue,
  step,
  onDone,
  onCancel,
}: {
  issue: Issue;
  step: 'resolve' | 'reopen';
  onDone: (outcome: IssueOutcome) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('issues');
  const { save, failure } = useStep(issue, onDone);
  const words = step === 'resolve' ? 'resolve_dialog' : 'reopen_dialog';
  return (
    <ConfirmDialog
      open
      title={t(`${words}.title`)}
      message={
        <>
          <p>{t(`${words}.message`)}</p>
          {failure && <Alert tone="error">{failure}</Alert>}
        </>
      }
      reasonRequired
      reasonLabel={t(`${words}.text`)}
      confirmLabel={t(`action.${step}`)}
      pending={save.isPending}
      onConfirm={(text) =>
        save.mutate(
          step === 'resolve'
            ? { step, body: { resolution: text.trim() } }
            : { step, body: { reason: text.trim() } },
        )
      }
      onCancel={onCancel}
    />
  );
}
