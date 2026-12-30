import { uuidv7 } from '@css/shared';
import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import { Alert, Button, Stack, Text } from '@/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { ApiFailure } from '../../../api/client';
import type { Placement } from '../../../api/schemas';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { ExportButton } from '../../../features/exports/ExportButton';
import { useAuth } from '../../../lib/auth';
import { ForbiddenContent } from '../../AdminLayout';
import { canImportDonors, canSeeDonors, canSendDonorMessages } from '../../roles';
import { useTabView } from '../../use-tab-view';
import { useFramedSession } from '../frame/session-context';
import { ReasonDialog } from '../ReasonDialog';
import { DonorDialog, SharesDialog } from './DonorDialog';
import { DonorTable } from './DonorTable';
import { ImportDialog } from './ImportDialog';
import { PhotoNoteDialog } from './PhotoNoteDialog';
import {
  animalsKey,
  cancelDonor,
  type Donor,
  DONOR_FILTER_KEYS,
  donorsKey,
  placeDonors,
  resendDonorMessage,
} from './qurbani-api';
import './qurbani.css';

type Open =
  | { kind: 'import' }
  | { kind: 'add' }
  | { kind: 'shares'; donor: Donor }
  | { kind: 'cancel'; donor: Donor }
  | { kind: 'note'; donor: Donor };

/**
 * The donor tab of a Qurbani session: the donors of both sheets and of the hand entry in one
 * list, the import of a sheet, a donor entered by hand, a count changed before the placement, a
 * donor cancelled with a reason, why a donor's photos could not reach them, and the placement press, which says how many cows and goats it
 * made and names the donors left out for want of a count. The server decides what the reader sees
 * and may do, by the session's reach.
 */
export function DonorsPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('admin.projects.qurbani');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const view = useTabView(DONOR_FILTER_KEYS);
  const [open, setOpen] = useState<Open | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Placement | null>(null);
  // one key per press: a lost answer retried by the client places the shares once
  const [placeKey, setPlaceKey] = useState(() => uuidv7());
  // placement and a cancel change the animals and their shares too
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: donorsKey(projectId) });
    void queryClient.invalidateQueries({ queryKey: animalsKey(projectId) });
  };
  const place = useMutation({
    mutationFn: () => placeDonors(projectId, placeKey),
    onSuccess: (result) => {
      setPlaced(result);
      setNote(null);
      setPlaceKey(uuidv7());
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: ({ donor, reason }: { donor: Donor; reason: string }) =>
      cancelDonor(donor.id, reason),
    onSuccess: (donor) => {
      setOpen(null);
      setNote(t('cancelled_done', { name: donor.name }));
      refresh();
    },
  });
  const resend = useMutation({
    mutationFn: resendDonorMessage,
    onSuccess: () => {
      setNote(t('resent'));
      refresh();
    },
  });
  if (!me) return null;
  if (!canSeeDonors(me)) return <ForbiddenContent />;
  const name = session ? localized(session.project.name, locale) : '';
  const count = (n: number) => formatCount(n, locale);
  const done = (text: string) => {
    setOpen(null);
    setPlaced(null);
    setNote(text);
    refresh();
  };
  // a refusal says why; a press that never reached the server says to try again
  const failureOf = (error: Error | null) =>
    error ? (error instanceof ApiFailure ? error.message : tc('state.error.text')) : null;
  const placeFailure = failureOf(place.error);
  const resendFailure = failureOf(resend.error);

  return (
    <>
      <DocumentTitle title={t('title', { name })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title', { name })}</h2>
      <Stack gap={2}>
        <div className="donor-actions">
          {canImportDonors(me) ? (
            <Button variant="secondary" onClick={() => setOpen({ kind: 'import' })}>
              {t('import')}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => setOpen({ kind: 'add' })}>
            {t('add')}
          </Button>
          <Button onClick={() => place.mutate()} loading={place.isPending}>
            {t('place')}
          </Button>
        </div>
        {placeFailure ? (
          <Alert tone="error" onDismiss={() => place.reset()}>
            {placeFailure}
          </Alert>
        ) : null}
        {resendFailure ? (
          <Alert tone="error" onDismiss={() => resend.reset()}>
            {resendFailure}
          </Alert>
        ) : null}
        {placed ? (
          <Alert
            tone={placed.needsCount.length ? 'warning' : 'success'}
            onDismiss={() => setPlaced(null)}
          >
            <Stack gap={1}>
              {placed.placedDonors ? (
                <>
                  <span>
                    {t('placed_done', { cows: count(placed.cows), goats: count(placed.goats) })}
                  </span>
                  <span>{t('placed_donors', { count: count(placed.placedDonors) })}</span>
                </>
              ) : (
                <span>{t('placed_none')}</span>
              )}
              {placed.needsCount.length ? (
                <>
                  <span>{t('needs_count_left', { count: count(placed.needsCount.length) })}</span>
                  <Text size="small">{placed.needsCount.map((d) => d.name).join(', ')}</Text>
                </>
              ) : null}
            </Stack>
          </Alert>
        ) : null}
        {note ? (
          <Alert tone="success" onDismiss={() => setNote(null)}>
            {note}
          </Alert>
        ) : null}
        {/* the list as it is filtered now, with each donor's animals and messages, to Excel */}
        <ExportButton
          list="donors"
          projectId={projectId}
          filters={{ ...view.filters, q: view.q || undefined }}
        />
        <DonorTable
          projectId={projectId}
          view={view}
          mayManage
          onShares={(donor) => setOpen({ kind: 'shares', donor })}
          onCancel={(donor) => {
            cancel.reset();
            setOpen({ kind: 'cancel', donor });
          }}
          {...(canSendDonorMessages(me)
            ? {
                onResend: (id: string) => resend.mutate(id),
                resending: resend.isPending ? resend.variables : null,
                // a closed session keeps the reasons written and takes no new one
                ...(session?.project.status === 'closed'
                  ? {}
                  : { onPhotoNote: (donor: Donor) => setOpen({ kind: 'note', donor }) }),
              }
            : {})}
        />
      </Stack>
      {open?.kind === 'import' ? (
        <ImportDialog
          projectId={projectId}
          onClose={() => setOpen(null)}
          onDone={(result) =>
            done(t('imported', { count: count(result.taken + result.takenAsNew) }))
          }
        />
      ) : null}
      {open?.kind === 'add' ? (
        <DonorDialog
          projectId={projectId}
          onClose={() => setOpen(null)}
          onDone={(donor) => done(t('created', { name: donor.name }))}
        />
      ) : null}
      {open?.kind === 'shares' ? (
        <SharesDialog
          donor={open.donor}
          onClose={() => setOpen(null)}
          onStale={refresh}
          onDone={(donor) => done(t('changed', { name: donor.name }))}
        />
      ) : null}
      {open?.kind === 'note' ? (
        <PhotoNoteDialog
          donor={open.donor}
          onClose={() => setOpen(null)}
          onStale={refresh}
          onDone={(donor) => done(t('noted_done', { name: donor.name }))}
        />
      ) : null}
      {open?.kind === 'cancel' ? (
        <ReasonDialog
          title={t('cancel_dialog.title', { name: open.donor.name })}
          confirm={t('cancel_dialog.confirm')}
          danger
          pending={cancel.isPending}
          error={cancel.error}
          onConfirm={({ reason }) => cancel.mutate({ donor: open.donor, reason })}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
