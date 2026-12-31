import { useTranslations } from 'use-intl';
import './cards.css';

const COPIED = ['components', 'form', 'rules', 'syllabus', 'scoring'] as const;
const AGAIN = [
  'dates',
  'budget',
  'areas',
  'volunteers',
  'quotas',
  'ready_forms',
  'public_link',
  'qurbani_prices',
] as const;

/** What a copy of a project brings, and what the new one is given again. */
export function CopyLists() {
  const t = useTranslations('admin.projects.copy_lists');
  return (
    <div className="copy-lists">
      <section aria-label={t('copied')}>
        <h3>{t('copied')}</h3>
        <ul>
          {COPIED.map((item) => (
            <li key={item}>{t(`copied_items.${item}`)}</li>
          ))}
        </ul>
      </section>
      <section aria-label={t('again')}>
        <h3>{t('again')}</h3>
        <ul>
          {AGAIN.map((item) => (
            <li key={item}>{t(`again_items.${item}`)}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
