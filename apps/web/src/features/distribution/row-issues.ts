/** One problem the row's schema found, as zod gives it. */
export interface RowIssue {
  path: readonly PropertyKey[];
  code: string;
  message: string;
}

/**
 * The words of one problem of a row: a rule's own message key in the reader's words, the photo
 * limit for too many photos, and otherwise the general row message, so a bare schema message in
 * English never reaches a row.
 */
export function rowIssueText(
  issue: RowIssue,
  words: {
    has: (key: string) => boolean;
    text: (key: string) => string;
    photoLimit: string;
    invalid: string;
  },
): string {
  if (words.has(issue.message)) return words.text(issue.message);
  if (issue.path[0] === 'photoCount' && issue.code === 'too_big') return words.photoLimit;
  return words.invalid;
}
