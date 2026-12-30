import { useTranslations } from 'use-intl';
import { ApiFailure, type ApiErrorDetail } from '../../api/client';

/** The refusal of a close that its guards name, each guard's own line first. */
const GUARDS = 'workflow.guard.template_project_close_guards';
const ANIMALS = 'animal_photos.complete';
const DONORS = 'donor_photos.accounted';

/** A guard's own line is keyed by the guard's name; the records it names follow it. */
const isGuardLine = (d: ApiErrorDetail) => (d.path ?? '').includes('.');

/** Each guard of a refused close with the records it names. */
function byGuard(details: readonly ApiErrorDetail[]) {
  const groups: { guard: ApiErrorDetail; named: ApiErrorDetail[] }[] = [];
  for (const d of details) {
    if (isGuardLine(d) || !groups.length) groups.push({ guard: d, named: [] });
    else groups.at(-1)!.named.push(d);
  }
  return groups;
}

/**
 * What a refused close waits for, all at once: on a Qurbani session the animals still without
 * their three photos (one held by no volunteer says how to give it) and the donors with neither
 * the photo email nor a reason, each list with its whole count; any other guard by its message.
 */
export function CloseBlockers({ error }: { error: unknown }) {
  const t = useTranslations('admin.projects');
  if (!(error instanceof ApiFailure) || error.code !== GUARDS) return null;
  const groups = byGuard(error.details);
  if (!groups.length) return null;
  const qurbani = (g: (typeof groups)[number]) =>
    g.guard.path === ANIMALS || g.guard.path === DONORS;
  const other = groups.filter((g) => !qurbani(g));
  return (
    <>
      {groups.filter(qurbani).map(({ guard, named }) => {
        const animals = guard.path === ANIMALS;
        const count = Number(guard.params?.count ?? named.length);
        const title = t(`lifecycle.blockers.${animals ? 'animals' : 'donors'}`, { count });
        return (
          <section key={guard.path} aria-label={title}>
            <strong>{title}</strong>
            <ul>
              {named.map((d) => {
                const p = d.params ?? {};
                const line = animals
                  ? t(
                      p.given === 'no'
                        ? 'lifecycle.blockers.not_given'
                        : 'lifecycle.blockers.no_photos',
                      {
                        animal: t(`qurbani.animal.${p.type === 'goat' ? 'goat' : 'cow'}`, {
                          number: p.number ?? '',
                        }),
                      },
                    )
                  : t('lifecycle.blockers.donor', { name: p.name ?? '' });
                return <li key={d.path ?? line}>{line}</li>;
              })}
            </ul>
            {count > named.length && (
              <p>{t('lifecycle.blockers.first', { shown: named.length, count })}</p>
            )}
          </section>
        );
      })}
      {other.length > 0 && (
        <section aria-label={t('lifecycle.blockers.other')}>
          <strong>{t('lifecycle.blockers.other')}</strong>
          <ul>
            {other.map(({ guard }) => (
              <li key={guard.path ?? guard.message}>{guard.message}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
