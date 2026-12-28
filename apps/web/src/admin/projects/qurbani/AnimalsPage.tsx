import { formatCount } from '@css/shared/format';
import { type Locale, localized } from '@css/shared/i18n';
import type { DonorMessageKind } from '@css/shared/qurbani';
import { Alert, Button, Stack } from '@/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { DocumentTitle } from '../../../components/DocumentTitle';
import { useAuth } from '../../../lib/auth';
import { ForbiddenContent } from '../../AdminLayout';
import {
  canAllocateAnimals,
  canDeallocateAnimals,
  canReplaceAnimalPhotos,
  canSendDonorMessages,
} from '../../roles';
import { useTabView } from '../../use-tab-view';
import { useFramedSession } from '../frame/session-context';
import { ReasonDialog } from '../ReasonDialog';
import { AnimalDetail } from './AnimalDetail';
import { AnimalTable } from './AnimalTable';
import {
  type Animal,
  ANIMAL_FILTER_KEYS,
  animalsKey,
  deallocateAnimal,
  getAnimal,
  donorsKey,
} from './qurbani-api';
import { SendMessagesDialog } from './SendMessagesDialog';
import './qurbani.css';

type Open =
  | { kind: 'send'; message: DonorMessageKind }
  | { kind: 'animal'; animal: Animal }
  | { kind: 'deallocate'; animal: Animal };

/**
 * The animal tab of a Qurbani session: every animal with its shares, volunteer, spot, step,
 * photos and messages; the ticked animals' donors told in one press, first of the volunteer and
 * the spot, then after the Qurbani with the three photos; an animal opened with its donors and
 * photos, a photo replaced from a file and an allocation cancelled with a reason. Animals are
 * given to a volunteer on the volunteer's profile.
 */
export function AnimalsPage() {
  const { me } = useAuth();
  const { projectId = '' } = useParams();
  const session = useFramedSession();
  const t = useTranslations('admin.projects.qurbani.animals');
  const tq = useTranslations('admin.projects.qurbani');
  const animalName = (a: Pick<Animal, 'type' | 'number'>) =>
    tq(`animal.${a.type}`, { number: a.number });
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const view = useTabView(ANIMAL_FILTER_KEYS);
  const [selected, setSelected] = useState<Map<string, Animal>>(new Map());
  const [open, setOpen] = useState<Open | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** The ticked animals read again, those on other pages too, after a photo or a refused press. */
  const reloadTicked = async () => {
    const ids = [...selected.keys()];
    if (ids.length === 0) return;
    const fresh = await Promise.all(ids.map((id) => getAnimal(id).catch(() => null)));
    setSelected(new Map(fresh.flatMap((a) => (a ? [[a.id, a] as const] : []))));
  };
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: animalsKey(projectId) });
    // the donor list shows how each donor was told
    void queryClient.invalidateQueries({ queryKey: donorsKey(projectId) });
  };
  const deallocate = useMutation({
    mutationFn: ({ animal, reason }: { animal: Animal; reason: string }) =>
      deallocateAnimal(animal.id, reason),
    onSuccess: (animal) => {
      setOpen(null);
      setSelected((prev) => {
        const next = new Map(prev);
        next.delete(animal.id);
        return next;
      });
      setNote(t('deallocated', { name: animalName(animal) }));
      refresh();
    },
  });
  if (!me) return null;
  if (!canAllocateAnimals(me)) return <ForbiddenContent />;
  const maySend = canSendDonorMessages(me);
  const name = session ? localized(session.project.name, locale) : '';
  const count = (n: number) => formatCount(n, locale);

  return (
    <>
      <DocumentTitle title={t('title', { name })} />
      {/* the session's frame names the project and draws the tabs; this names the tab's page */}
      <h2 className="app-sr-only">{t('title', { name })}</h2>
      <Stack gap={2}>
        <Alert tone="info">{t('allocate_hint')}</Alert>
        {note ? (
          <Alert tone="success" onDismiss={() => setNote(null)}>
            {note}
          </Alert>
        ) : null}
        <AnimalTable
          projectId={projectId}
          view={view}
          selected={maySend ? selected : null}
          onSelect={maySend ? setSelected : null}
          bulkActions={
            <span className="donor-actions">
              <Button
                variant="secondary"
                onClick={() => setOpen({ kind: 'send', message: 'pre_notification' })}
              >
                {t('send.pre_notification')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setOpen({ kind: 'send', message: 'animal_photos' })}
              >
                {t('send.animal_photos')}
              </Button>
            </span>
          }
          onOpen={(animal) => setOpen({ kind: 'animal', animal })}
        />
      </Stack>
      {open?.kind === 'send' ? (
        <SendMessagesDialog
          projectId={projectId}
          kind={open.message}
          animals={[...selected.values()]}
          onClose={() => setOpen(null)}
          onFailed={() => {
            refresh();
            void reloadTicked();
          }}
          onDone={(result) => {
            setOpen(null);
            setSelected(new Map());
            setNote(
              [
                t('sent', { count: count(result.queued), animals: count(result.animals) }),
                result.noAddress ? t('no_address', { count: count(result.noAddress) }) : null,
              ]
                .filter(Boolean)
                .join(' '),
            );
            refresh();
          }}
        />
      ) : null}
      {open?.kind === 'animal' ? (
        <AnimalDetail
          animal={open.animal}
          mayDeallocate={canDeallocateAnimals(me)}
          mayReplace={canReplaceAnimalPhotos(me)}
          onClose={() => setOpen(null)}
          onDeallocate={(animal) => {
            deallocate.reset();
            setOpen({ kind: 'deallocate', animal });
          }}
          onChanged={() => {
            refresh();
            void reloadTicked();
          }}
        />
      ) : null}
      {open?.kind === 'deallocate' ? (
        <ReasonDialog
          title={t('deallocate_title', { name: animalName(open.animal) })}
          confirm={t('deallocate')}
          danger
          pending={deallocate.isPending}
          error={deallocate.error}
          notice={t('deallocate_notice')}
          onConfirm={({ reason }) => deallocate.mutate({ animal: open.animal, reason })}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
