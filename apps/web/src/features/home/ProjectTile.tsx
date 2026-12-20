import { ProgressBar } from '@/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CardCover } from '../../admin/projects/CardCover';

/**
 * A project on the home (docs/ui/DESIGN_SYSTEM.md, "A home"): its cover, its name as the link the
 * whole card answers to, how far it is as a bar, one line of where it stands, and the next step as
 * a chip. The name alone is the link's name, so a screen reader hears the project and the rest as
 * the card's text.
 */
export function ProjectTile({
  to,
  seed,
  coverFileId = null,
  name,
  progress,
  line,
  children,
}: {
  to: string;
  /** The record's id: the same drawn cover every time. */
  seed: string;
  coverFileId?: string | null;
  name: string;
  progress?: { label: string; value: number; max: number };
  line?: string;
  /** The next step, a chip or two. */
  children?: ReactNode;
}) {
  return (
    <li className="home-project">
      <span className="home-project-cover">
        <CardCover fileId={coverFileId} seed={seed} />
      </span>
      <div className="home-project-body">
        <Link to={to} className="home-project-name">
          {name}
        </Link>
        {progress && (
          <ProgressBar
            label={progress.label}
            value={Math.min(progress.value, progress.max)}
            max={progress.max}
            // the label already says both numbers
            showValue={false}
            size="small"
          />
        )}
        {line && <p className="my-work-muted">{line}</p>}
        {children && <div className="my-work-row">{children}</div>}
      </div>
    </li>
  );
}
