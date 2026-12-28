import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { photosGone } from '@css/shared/qurbani';
import { Alert, Button, ProfileSection, Stack, Text } from '@/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { LoadError } from '../../components/LoadError';
import { spotName } from '../../features/qurbani/animal-name';
import {
  type Animal,
  animalsKey,
  deallocateAnimal,
  donorsKey,
  volunteerAnimals,
  volunteerAnimalsKey,
} from '../projects/qurbani/qurbani-api';
import { ReasonDialog } from '../projects/ReasonDialog';
import { AllocateDialog } from './AllocateDialog';

/**
 * The animals a volunteer holds on one Qurbani session, on the volunteer's profile: each with its
 * spot and step, an allocation cancelled with a reason until the photos went to its donors, and
 * "পশু বরাদ্দ" that gives more. A cow given with free shares is named once it is given.
 */
export function AnimalAllocation({
  projectId,
  projectName,
  userId,
  volunteerName,
  area,
  mayDeallocate,
}: {
  projectId: string;
  projectName: string;
  userId: string;
  volunteerName: string;
  area: { divisionId: string; districtId: string; upazilaId: string; unionId: string };
  mayDeallocate: boolean;
}) {
  const t = useTranslations('admin.projects.qurbani');
  const tl = useTranslations('admin.volunteers.animals');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const count = (n: number) => formatCount(n, locale);
  const name = (a: Pick<Animal, 'type' | 'number'>) => t(`animal.${a.type}`, { number: a.number });
  const held = useQuery({
    queryKey: volunteerAnimalsKey(projectId, userId),
    queryFn: () => volunteerAnimals(projectId, userId),
  });
  const [open, setOpen] = useState<'allocate' | Animal | null>(null);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: animalsKey(projectId) });
    // the donor tab shows each donor's animals and how they were told
    void queryClient.invalidateQueries({ queryKey: donorsKey(projectId) });
  };
  const cancel = useMutation({
    mutationFn: ({ animal, reason }: { animal: Animal; reason: string }) =>
      deallocateAnimal(animal.id, reason),
    onSuccess: (animal) => {
      setOpen(null);
      setNote({ tone: 'success', text: tl('deallocated', { name: name(animal) }) });
      refresh();
    },
  });
  const animals = held.data ?? [];
  const cows = animals.filter((a) => a.type === 'cow').length;
  const goats = animals.length - cows;

  return (
    <ProfileSection title={tl('title', { project: projectName })} icon="package">
      <Stack gap={2}>
        {note ? (
          <Alert tone={note.tone} onDismiss={() => setNote(null)}>
            {note.text}
          </Alert>
        ) : null}
        {held.error ? (
          <LoadError error={held.error} onRetry={() => void held.refetch()} />
        ) : held.isPending ? (
          <Text tone="muted">{tl('loading')}</Text>
        ) : animals.length === 0 ? (
          <Text tone="muted">{tl('none')}</Text>
        ) : (
          <>
            <Text>{tl('held', { cows: count(cows), goats: count(goats) })}</Text>
            <ul className="admin-plain-list">
              {animals.map((a) => (
                <li key={a.id}>
                  <Stack direction="row" wrap align="center" gap={2}>
                    <strong>{name(a)}</strong>
                    <span className="admin-muted">{spotName(a.spot, locale) ?? tl('no_spot')}</span>
                    <span>{t(`animals.state.${a.state}`)}</span>
                    {mayDeallocate && !photosGone(a.state) ? (
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => {
                          cancel.reset();
                          setOpen(a);
                        }}
                      >
                        {tl('deallocate')}
                      </Button>
                    ) : null}
                  </Stack>
                </li>
              ))}
            </ul>
          </>
        )}
        <Stack direction="row" wrap gap={2} align="center">
          <Button variant="secondary" onClick={() => setOpen('allocate')}>
            {tl('allocate')}
          </Button>
          <Link to={`/admin/projects/${projectId}/animals?volunteerId=${userId}`}>
            {tl('on_tab')}
          </Link>
        </Stack>
      </Stack>
      {open === 'allocate' ? (
        <AllocateDialog
          projectId={projectId}
          userId={userId}
          volunteerName={volunteerName}
          area={area}
          onClose={() => setOpen(null)}
          onDone={(allocation) => {
            setOpen(null);
            const given = allocation.animals.map(name).join(', ');
            setNote(
              allocation.warnings.length
                ? {
                    tone: 'warning',
                    text: tl('given_free', {
                      names: given,
                      free: allocation.warnings
                        .map((w) => tl('free_of', { name: name(w), count: count(w.free) }))
                        .join(', '),
                    }),
                  }
                : { tone: 'success', text: tl('given', { names: given }) },
            );
            refresh();
          }}
        />
      ) : null}
      {open !== null && open !== 'allocate' ? (
        <ReasonDialog
          title={tl('deallocate_title', { name: name(open) })}
          confirm={tl('deallocate')}
          danger
          pending={cancel.isPending}
          error={cancel.error}
          notice={t('animals.deallocate_notice')}
          onConfirm={({ reason }) => cancel.mutate({ animal: open, reason })}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </ProfileSection>
  );
}
