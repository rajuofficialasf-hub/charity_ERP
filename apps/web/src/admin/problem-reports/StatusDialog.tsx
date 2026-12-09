import { ConfirmDialog } from '@/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import {
  moveReport,
  type ProblemReport,
  PROBLEM_REPORTS_KEY,
} from '../../features/problem-reports/problem-reports-api';

/** The answers that mean the report is no longer as it was read: moved, or changed. */
const STALE = [409, 412];

/** The two moves a reader makes: take a report up, or resolve it with a comment. */
export type ReportMove = 'in_progress' | 'resolved';

/**
 * Takes a report up, or resolves it with a comment the reporter will read, as it was read. A
 * report another reader moved in the meantime is not moved: the lists are read again and the
 * reader is told.
 */
export function StatusDialog({
  report,
  move,
  onDone,
  onCancel,
}: {
  report: ProblemReport;
  move: ReportMove;
  /** The report moved (`true`), or it had changed and the lists were read again. */
  onDone: (moved: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('problem-reports.admin');
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: PROBLEM_REPORTS_KEY });
  const save = useMutation({
    mutationFn: (comment: string) =>
      moveReport(
        report.id,
        report.version,
        move === 'resolved'
          ? { status: 'resolved', comment: comment.trim() }
          : { status: 'in_progress' },
      ),
    onSuccess: async () => {
      await refresh();
      onDone(true);
    },
    onError: async (error) => {
      if (!(error instanceof ApiFailure) || !STALE.includes(error.status)) return;
      await refresh();
      onDone(false);
    },
  });
  // the server's refusal in its own words; anything else is a request that got no answer
  const failure = !save.isError
    ? null
    : save.error instanceof ApiFailure
      ? (save.error.details[0]?.message ?? save.error.message)
      : t('offline');
  const resolving = move === 'resolved';
  const words = resolving ? 'resolve_dialog' : 'start_dialog';
  return (
    <ConfirmDialog
      open
      title={t(`${words}.title`)}
      message={
        <>
          <p>{t(`${words}.message`)}</p>
          {failure && <p className="admin-error">{failure}</p>}
        </>
      }
      reasonRequired={resolving}
      reasonLabel={resolving ? t('resolve_dialog.comment') : undefined}
      confirmLabel={t(resolving ? 'resolve' : 'start')}
      pending={save.isPending}
      onConfirm={(comment) => save.mutate(comment)}
      onCancel={onCancel}
    />
  );
}
