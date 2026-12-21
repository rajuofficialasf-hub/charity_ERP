import { Button, Card, type ExtendedIconName, IconTile, LinkButton, type Tone } from '@/ui';
import type { ReactNode } from 'react';
import './profile-glance.css';

/** The screen from which the person's card stands in a column beside the page. */
export const GLANCE_SIDE = '(min-width: 1024px)';

/**
 * A person's profile at a glance: the person's card first and the page under it, and from 1024 px
 * the card in a column that stays in view while the page beside it moves.
 */
export function ProfileGlance({ person, children }: { person: ReactNode; children: ReactNode }) {
  return (
    <div className="profile-glance">
      <div className="profile-glance-person">{person}</div>
      <div className="profile-glance-page">{children}</div>
    </div>
  );
}

export interface ProfileFigure {
  id: string;
  label: string;
  /** Left out of the row when the profile does not hold it (the server sent nothing to count). */
  value: string | number | null | undefined;
}

/** A few figures of the person under the head, three across on a phone. */
export function ProfileFigures({ items }: { items: readonly ProfileFigure[] }) {
  const shown = items.filter(
    (item) => item.value !== null && item.value !== undefined && item.value !== '',
  );
  if (shown.length === 0) return null;
  return (
    <dl className="profile-figures" data-count={shown.length}>
      {shown.map((item) => (
        <div className="profile-figure" key={item.id}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface ProfileMark {
  id: string;
  tone: Tone;
  icon: ExtendedIconName;
  text: string;
  /** A second, quieter line: the reason, the date. */
  detail?: string;
  /** Where the reader goes for it: a tab of the profile (`onClick`) or another page (`to`). */
  action?: { label: string; to: string } | { label: string; onClick: () => void };
}

/** What a reader should know about the person now, each mark with its tone icon and its words. */
export function ProfileNow({
  title,
  marks,
  none,
}: {
  title: string;
  marks: readonly ProfileMark[];
  /** The quiet line when nothing needs the reader. */
  none: string;
}) {
  // nothing to know takes one quiet row, not a card of its own height
  if (marks.length === 0)
    return (
      <Card>
        <div className="profile-mark">
          <IconTile icon="check" tone="success" size="small" />
          <div className="profile-mark-words">
            <span className="profile-mark-text">{title}</span>
            <span className="profile-mark-detail">{none}</span>
          </div>
        </div>
      </Card>
    );
  return (
    <Card title={title}>
      <ul className="profile-now">
        {marks.map((mark) => (
          <li className="profile-mark" key={mark.id}>
            <IconTile icon={mark.icon} tone={mark.tone} size="small" />
            <div className="profile-mark-words">
              <span className="profile-mark-text">{mark.text}</span>
              {mark.detail && <span className="profile-mark-detail">{mark.detail}</span>}
            </div>
            {mark.action &&
              ('to' in mark.action ? (
                <LinkButton variant="text" to={mark.action.to}>
                  {mark.action.label}
                </LinkButton>
              ) : (
                <Button variant="text" onClick={mark.action.onClick}>
                  {mark.action.label}
                </Button>
              ))}
          </li>
        ))}
      </ul>
    </Card>
  );
}
