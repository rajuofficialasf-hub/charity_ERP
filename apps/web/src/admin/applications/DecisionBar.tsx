import { Button, ConfirmDialog, FormBar, Text } from '@/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { ApiFailure } from '../../api/client';
import { useMedia } from '../../lib/use-media';
import {
  askedComments,
  type CommentReason,
  countsUnits,
  type OfficeAction,
  officeAct,
  type OfficeApplication,
  unitsToApprove,
} from './applications-api';
import { DecisionDialog, type DecisionTexts } from './DecisionDialog';
import { useRoomWarnings } from './room-warnings';
import { VerifyDialog } from './VerifyDialog';

/**
 * The actions an official takes from the record, in the order of the cycle. The start of a review
 * has no button: sending a submitted application for approval, or editing its answers, starts it.
 */
const ACTIONS: OfficeAction[] = [
  'send_for_approval',
  'approve',
  'pull_from_waitlist',
  'waitlist',
  'reject',
  'return_to_review',
  'reject_unverified',
  'delete',
];
/** The verifications: one button, whose dialog chooses the link or the new profile by a lookup. */
const VERIFY: OfficeAction[] = ['verify_link', 'verify_create'];
/** The actions that ask for the office's reason, and the one that asks for the volunteer's message too. */
const WITH_REASON: OfficeAction[] = ['reject', 'return_to_review', 'reject_unverified', 'waitlist'];
/** The approvals, asked once more before they are sent: an approval locks the answers. */
const CONFIRMED: OfficeAction[] = ['approve', 'pull_from_waitlist'];
/** The decisions that end an application's hopes in this project, drawn in the danger tone. */
const DANGER: OfficeAction[] = ['reject', 'reject_unverified', 'delete'];
/** A phone, where the main move spans the bar and the others share the line under it. */
const PHONE = '(max-width: 599.95px)';
/** The action awaiting its texts, with the comments it asks for. */
interface Asking {
  action: OfficeAction;
  reasons: CommentReason[];
}

/** What a move or a failure tells the official on the page. */
export interface DecisionNotice {
  tone: 'success' | 'error';
  text: string;
}

/** The words of a failed write: a changed version says so, the server's own message otherwise. */
export function useFailureText() {
  const t = useTranslations('applications.office');
  const tc = useTranslations('common');
  return (error: unknown) =>
    error instanceof ApiFailure && error.status === 412
      ? t('stale')
      : error instanceof ApiFailure
        ? error.message
        : tc('state.error.text');
}

/**
 * The moves an official may make on an application now, with the dialogs they open: the one main
 * move first, the others beside it. On the record's page they stay at the bottom of the screen;
 * in the list's panel they are the panel's foot. Nothing is drawn where the official has no move.
 */
export function DecisionBar({
  application: a,
  etag,
  place,
  onNotice,
  onChanged,
  onStale,
  onActed,
  onDeleted,
}: {
  application: OfficeApplication;
  etag: string;
  place: 'page' | 'panel';
  onNotice: (notice: DecisionNotice) => void;
  /** Reads the record and its lists again after a move. */
  onChanged: () => Promise<unknown>;
  /** Reads the record again when its version had changed under the official. */
  onStale: () => Promise<unknown>;
  /** A move other than the delete was made, before its notice. */
  onActed?: () => void;
  /** The application is gone: where the official continues. */
  onDeleted: (projectId: string) => void;
}) {
  const t = useTranslations('applications.office');
  const failureText = useFailureText();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [verifying, setVerifying] = useState(false);
  const wide = !useMedia(PHONE);
  // on tree planting an approval fixes the saplings, and waits for the field visit
  const saplings = countsUnits(a);
  const visitWaits = saplings && a.visitRecorded === false;
  const [typedUnits, setTypedUnits] = useState<number | null>(null);
  const act = useMutation({
    mutationFn: (input: { action: OfficeAction } & DecisionTexts) =>
      officeAct(a.id, etag, input.action, {
        reason: input.reason,
        message: input.message,
        comment: input.comment,
        approvedUnits: input.approvedUnits,
      }),
    onSuccess: async (result, input) => {
      setAsking(null);
      onActed?.();
      await onChanged();
      // a deleted application has no page any more; the list is where the official continues
      if (input.action === 'delete') {
        onDeleted(result.data.projectId);
        return;
      }
      onNotice({ tone: 'success', text: t(`done.${input.action}`) });
    },
    onError: async (error, input) => {
      // a changed version is read again, so the next try carries the version the record has now
      if (error instanceof ApiFailure && error.status === 412) await onStale();
      // the server asked for a comment the screen did not know of (another decision came first):
      // the dialog opens with the reasons it named
      const reasons = askedComments(error);
      if (reasons?.length) {
        act.reset();
        setAsking({ action: input.action, reasons });
        return;
      }
      // the decision dialog shows its own failure and keeps the texts typed
      if (asking && asking.action !== 'delete') return;
      setAsking(null);
      onNotice({ tone: 'error', text: failureText(error) });
    },
  });
  // an approval asked about reads what it would pass, the target or the budget, as it opens
  const warnings = useRoomWarnings(
    a.projectId,
    saplings ? (typedUnits ?? 1) : 1,
    Boolean(asking && CONFIRMED.includes(asking.action)) && (!saplings || typedUnits !== null),
    saplings,
  );
  const may = (action: OfficeAction) => a.availableActions.includes(action);
  // the entry is checked against the profiles now, so a profile made after the entry still links
  const verifiable = VERIFY.some(may);
  const moves = ACTIONS.filter(may);
  if (!verifiable && !moves.length) return null;
  const hinted = (action: OfficeAction) => a.decisionHints[action] ?? [];
  const start = (action: OfficeAction) => {
    // a refusal belongs to the move that met it: the next move's dialog opens without it
    act.reset();
    if (
      WITH_REASON.includes(action) ||
      CONFIRMED.includes(action) ||
      action === 'delete' ||
      hinted(action).length
    )
      setAsking({ action, reasons: hinted(action) });
    else act.mutate({ action });
  };
  // one main move: the verification of an entry that waits for it, else the first move forward
  const main = verifiable ? null : moves.find((action) => !DANGER.includes(action));
  const buttons = (
    <>
      {visitWaits && moves.some((action) => CONFIRMED.includes(action)) ? (
        <Text tone="muted" size="small">
          {t('decision.visit_waits')}
        </Text>
      ) : null}
      {verifiable ? (
        <Button variant="primary" fullWidth={!wide} onClick={() => setVerifying(true)}>
          {t('action.verify')}
        </Button>
      ) : null}
      {moves.map((action) => (
        <Button
          key={action}
          variant={action === main ? 'primary' : DANGER.includes(action) ? 'danger' : 'secondary'}
          fullWidth={action === main && !wide}
          loading={act.isPending && !asking}
          disabled={visitWaits && CONFIRMED.includes(action)}
          onClick={() => start(action)}
        >
          {t(`action.${action}`)}
        </Button>
      ))}
    </>
  );
  return (
    <>
      {place === 'page' ? (
        <FormBar label={t('decision.bar')} stick="always">
          {buttons}
        </FormBar>
      ) : (
        <div role="group" aria-label={t('decision.bar')} className="application-panel-foot">
          {buttons}
        </div>
      )}
      {asking && asking.action !== 'delete' ? (
        <DecisionDialog
          title={t(`dialog.${asking.action as 'reject'}`)}
          confirm={t(`action.${asking.action}`)}
          withReason={WITH_REASON.includes(asking.action)}
          withMessage={asking.action === 'reject'}
          note={CONFIRMED.includes(asking.action) ? t('dialog.approve_note') : undefined}
          comments={asking.reasons}
          warnings={warnings}
          mobileChange={CONFIRMED.includes(asking.action) ? a.profileMobileChange : null}
          danger={DANGER.includes(asking.action)}
          units={
            saplings && CONFIRMED.includes(asking.action)
              ? {
                  start: unitsToApprove(a),
                  recommended:
                    [...(a.visits ?? [])].reverse().find((v) => v.recommendation === 'approve')
                      ?.recommendedUnits ?? null,
                  asked: a.requestedUnits ?? null,
                  onChange: setTypedUnits,
                }
              : undefined
          }
          pending={act.isPending}
          error={act.error ? failureText(act.error) : null}
          onConfirm={(input) => act.mutate({ action: asking.action, ...input })}
          onClose={() => {
            act.reset();
            setAsking(null);
          }}
        />
      ) : null}
      {verifying ? (
        <VerifyDialog
          application={a}
          etag={etag}
          onClose={() => setVerifying(false)}
          onDone={async (done) => {
            onNotice({ tone: 'success', text: t(`done.${done}`) });
            setVerifying(false);
            await onChanged();
          }}
          onChanged={onChanged}
        />
      ) : null}
      <ConfirmDialog
        open={asking?.action === 'delete'}
        tone="danger"
        title={t('dialog.delete')}
        confirmLabel={t('action.delete')}
        pending={act.isPending}
        onConfirm={() => act.mutate({ action: 'delete' })}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
