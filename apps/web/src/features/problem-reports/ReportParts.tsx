import { Text } from '@/ui';
import type { ReactNode } from 'react';
import './problem-reports.css';

/** What a person wrote, with its line breaks, and a long word broken where it must. */
export function ReportText({ children }: { children: string }) {
  return <div className="problem-report-text">{children}</div>;
}

/** What a person wrote in a list row: three lines at most, the rest in the report itself. */
export function ReportSnippet({ children }: { children: string }) {
  return <span className="problem-report-snippet">{children}</span>;
}

/** The reply to a report: its heading, the comment, and who gave it when there is room. */
export function ReportReply({
  label,
  comment,
  footer,
}: {
  label: string;
  comment: string;
  footer?: ReactNode;
}) {
  return (
    <div className="problem-report-reply">
      <Text tone="muted">{label}</Text>
      <ReportText>{comment}</ReportText>
      {footer && <Text tone="muted">{footer}</Text>}
    </div>
  );
}
