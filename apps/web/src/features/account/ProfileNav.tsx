import { type ExtendedIconName, Icon } from '@/ui';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

/**
 * The sections of the profile as a list of buttons: one open at a time. On a phone they are one row
 * that moves sideways, and the row fades on each side where more sections wait.
 */
export function ProfileNav<Key extends string>({
  sections,
  current,
  waiting,
  busy,
  onSelect,
}: {
  sections: { key: Key; title: string; icon: ExtendedIconName }[];
  current: Key;
  /** Sections with a request waiting for the person (a code or a photo to give). */
  waiting: ReadonlySet<Key>;
  /** A send is running: the section can not be left meanwhile. */
  busy: boolean;
  onSelect: (key: Key) => void;
}) {
  const t = useTranslations('registration.profile');
  const id = useId();
  const row = useRef<HTMLElement>(null);
  const [more, setMore] = useState<'start' | 'end' | 'both'>();
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore(start && end ? 'both' : start ? 'start' : end ? 'end' : undefined);
  }, []);
  // measured again when the sections or their names change: another language gives other widths
  const held = sections.map((section) => `${section.key}:${section.title}`).join('|');
  useEffect(() => {
    measure();
    const el = row.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [measure, held]);
  return (
    <nav
      ref={row}
      aria-label={t('nav_label')}
      className="profile-nav"
      data-more={more}
      onScroll={measure}
    >
      {sections.map(({ key, title, icon }) => {
        const attention = waiting.has(key);
        return (
          <button
            key={key}
            type="button"
            className="profile-nav-item"
            disabled={busy && current !== key}
            aria-current={current === key ? 'true' : undefined}
            aria-describedby={attention ? `${id}-${key}` : undefined}
            onClick={() => onSelect(key)}
          >
            <Icon name={icon} size={18} />
            <span>{title}</span>
            {attention && (
              <>
                <span className="profile-nav-dot" aria-hidden="true" />
                <span id={`${id}-${key}`} hidden>
                  {t('edit.status.open')}
                </span>
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}
