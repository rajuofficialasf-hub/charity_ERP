/**
 * The kinds of help a beneficiary's profile lists, newest first: a distribution, a support
 * payment, a purchase whose evidence the office kept, and a house or tube well completed.
 */
export const HELP_KINDS = ['distribution', 'support', 'purchase', 'construction'] as const;
export type HelpKind = (typeof HELP_KINDS)[number];
